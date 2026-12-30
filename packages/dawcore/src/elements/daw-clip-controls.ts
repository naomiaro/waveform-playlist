import { LitElement, css, html, nothing, unsafeCSS } from 'lit';
import type { PropertyValues, TemplateResult } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import {
  clipControlsText,
  FORCED_COLORS_QUERY,
  formatAnnotationTime,
  ignoreHeldEnter,
  isComposingKey,
  isElementShown,
  readTypedTime,
  stopUnavailablePresses,
} from '@waveform-playlist/core';
import type { ClipId, ClipStepAction } from '@waveform-playlist/core';
import type { ClipFacts } from '@waveform-playlist/engine';
import { clipControlsHostOf, type ClipControlsHost } from '../interactions/clip-controls-host';
import { themeVar } from '../styles/theme';
import {
  FILLED_CONTROL_RING,
  TARGET_SIZE,
  UNAVAILABLE_TRANSPORT_PERCENT,
} from '../styles/track-button-look';
import { whenEditorDefined } from '../utils/host-editor';
import { warnOnce } from '../utils/transport-capability';

const STEPS: readonly ClipStepAction[] = [
  'moveEarlier',
  'moveLater',
  'trimStartEarlier',
  'trimStartLater',
  'trimEndEarlier',
  'trimEndLater',
];

type FieldName = 'start' | 'length';

/** What is being typed in a field, and for which clip: another clip's shows its own time. */
interface Draft {
  readonly clipId: ClipId;
  readonly text: string;
  /** The time of the field when the text was refused as no time; `null` while it is typed. */
  readonly refusedAt: number | null;
}

const FIELDS: readonly FieldName[] = ['start', 'length'];

const timeOf = (field: FieldName, clip: ClipFacts | null): number | null =>
  (field === 'start' ? clip?.start : clip?.duration) ?? null;

const shownTime = (seconds: number | null): string =>
  seconds === null ? '' : formatAnnotationTime(seconds);

/**
 * The panel that moves, trims and removes the selected clip without a drag
 * (#1113, WCAG 2.5.7): its name, a field for its start and one for its length,
 * and a button for each step. The page places it, as `<daw-transport>`: `for`
 * names a `<daw-editor>` by DOM id in this element's own tree, or it is inside
 * the editor.
 *
 * With no clip selected its buttons are unavailable (`aria-disabled`) and its
 * fields read-only, so none of them loses the focus. The words are the
 * editor's `clipControlsText`.
 *
 * @csspart name - The clip's name.
 * @csspart field - A time field.
 * @csspart button - A button.
 * @csspart unavailable - A button that can do nothing now, beside `button`.
 * @csspart problem - What is wrong with the text of a field.
 */
@customElement('daw-clip-controls')
export class DawClipControlsElement extends LitElement {
  /** The DOM id of the `<daw-editor>`. Without it: the editor around this element. */
  @property() for = '';

  @state() private _drafts: Partial<Record<FieldName, Draft>> = {};

  private _host: ClipControlsHost | null = null;
  /** Ends the subscription to the current editor. */
  private _unsubscribe: (() => void) | null = null;
  /** Ends the waits and the watch of the current connection. */
  private _connection: AbortController | null = null;

  constructor() {
    super();
    this.addEventListener('pointerdown', () => {
      if (this._target()) return;
      warnOnce(
        this,
        '[dawcore] <daw-clip-controls> has no <daw-editor>: name one by its id with for="…", ' +
          'or put the panel inside it'
      );
    });
  }

  /**
   * Gives the focus to the first field. Not `delegatesFocus`: Safari gives a
   * pressed button no focus, and would give it to that field instead, so that
   * the time typed there is not handed over.
   */
  override focus(options?: FocusOptions): void {
    this.shadowRoot?.querySelector('input')?.focus(options);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this._connection = new AbortController();
    const { signal } = this._connection;
    // The editor can come after this element, be replaced, or get its id later.
    const watch = new MutationObserver(() => this._relink());
    watch.observe(this.getRootNode(), {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['id'],
    });
    signal.addEventListener('abort', () => watch.disconnect());
    if (!customElements.get('daw-editor')) whenEditorDefined(signal, () => this._relink());
    this._relink();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this._connection?.abort();
    this._connection = null;
    this._link(null);
    this._drafts = {};
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('for') && this.isConnected) this._relink();
    this._dropOldDrafts();
  }

  protected override firstUpdated(): void {
    for (const button of this.renderRoot.querySelectorAll('button')) stopUnavailablePresses(button);
  }

  /**
   * Text belongs to the clip it was typed for, and refused text to the time it
   * was typed over; text that is being typed outlasts a change of that time.
   * Dropped, not only hidden: the clip or the time can come back.
   */
  private _dropOldDrafts(): void {
    const clip = this._host?._selectedClip() ?? null;
    for (const field of FIELDS) {
      const draft = this._drafts[field];
      if (!draft) continue;
      const isRefusedElsewhere =
        draft.refusedAt !== null && draft.refusedAt !== timeOf(field, clip);
      if (!clip?.editable || draft.clipId !== clip.clipId || isRefusedElsewhere) {
        this._setDraft(field, undefined);
      }
    }
  }

  /** What the panel is linked to: the element with the id in `for`, else the editor around it. */
  private _target(): Element | null {
    if (!this.for) return this.closest('daw-editor');
    const root = this.getRootNode() as Partial<Document>;
    return root.getElementById?.(this.for) ?? null;
  }

  private _relink(): void {
    const target = this._target();
    const host = clipControlsHostOf(target);
    if (target && host === null) {
      warnOnce(
        this,
        target.localName === 'daw-editor'
          ? '[dawcore] <daw-clip-controls>: its <daw-editor> does not support the clip panel, ' +
              'so the panel has nothing to edit. Load both from the same version of @dawcore/components'
          : '[dawcore] <daw-clip-controls for="' +
              this.for +
              '">: the element with that id is a <' +
              target.localName +
              '>, not a <daw-editor>'
      );
    }
    this._link(host === 'undefined-yet' ? null : host);
  }

  private _link(host: ClipControlsHost | null): void {
    if (host === this._host) return;
    this._unsubscribe?.();
    this._host = host;
    this._unsubscribe = host?._subscribeClipControls(() => this.requestUpdate()) ?? null;
    this.requestUpdate();
  }

  private _draftOf(field: FieldName, clip: ClipFacts | null): Draft | null {
    const draft = this._drafts[field];
    return draft && draft.clipId === clip?.clipId ? draft : null;
  }

  private _setDraft(field: FieldName, draft: Draft | undefined): void {
    this._drafts = { ...this._drafts, [field]: draft };
  }

  private _onInput(field: FieldName, event: Event): void {
    const clip = this._host?._selectedClip();
    if (!clip) return;
    const text = (event.target as HTMLInputElement).value;
    const isShown = text === shownTime(timeOf(field, clip));
    this._setDraft(field, isShown ? undefined : { clipId: clip.clipId, text, refusedAt: null });
  }

  /** What was typed goes to the editor; text that is no time stays, with a word about it. */
  private _handOver(
    field: FieldName,
    clip = this._host?._selectedClip() ?? null,
    draft = this._draftOf(field, clip)
  ): void {
    const seconds = timeOf(field, clip);
    if (!clip || !draft || seconds === null) return;
    const time = readTypedTime(draft.text, seconds);
    if (time.kind === 'unreadable') {
      this._setDraft(field, { ...draft, refusedAt: seconds });
      return;
    }
    this._setDraft(field, undefined);
    if (time.kind === 'same') return;
    const editing = this._host?._clipEditing;
    if (field === 'start') editing?.setStart(clip.clipId, time.seconds);
    else editing?.setDuration(clip.clipId, time.seconds);
  }

  /**
   * The field was left: its time is handed over, to the clip it was typed for,
   * also when the focus goes to another clip and selects that one. Not when the
   * panel is hidden or leaves the page with the text in it, of which only some
   * browsers tell the field: the text is dropped. Chromium does so before the
   * panel is out, so a blur that names no element waits for a microtask.
   */
  private _onBlur(field: FieldName, event: FocusEvent): void {
    const input = event.target as Element;
    const clip = this._host?._selectedClip() ?? null;
    const draft = this._draftOf(field, clip);
    if (!draft) return;
    const connection = this._connection;
    const leave = () => {
      if (this._connection === connection && isElementShown(input)) {
        this._handOver(field, clip, draft);
      } else this._setDraft(field, undefined);
    };
    if (event.relatedTarget) leave();
    else queueMicrotask(leave);
  }

  private _onKeyDown(field: FieldName, event: KeyboardEvent): void {
    if (isComposingKey(event)) return;
    if (event.key === 'Enter') {
      // The focus stays, and a form around the editor is not sent, also when
      // the field is read-only.
      event.preventDefault();
      this._handOver(field);
    } else if (
      event.key === 'Escape' &&
      this._draftOf(field, this._host?._selectedClip() ?? null)
    ) {
      event.preventDefault();
      this._setDraft(field, undefined);
    }
  }

  private _field(
    field: FieldName,
    clip: ClipFacts | null,
    label: string,
    notATime: string
  ): TemplateResult {
    const draft = this._draftOf(field, clip);
    const isRefused = draft !== null && draft.refusedAt !== null;
    // A new alert each time: in Chrome, VoiceOver does not say a text its region
    // had before, and its cursor stops at an empty one.
    const problem = isRefused
      ? html`<span id=${`${field}-problem`} part="problem" role="alert">${notATime}</span>`
      : nothing;
    return html`<span class="field">
      <label for=${field}>${label}</label>
      <span class="input-and-message">
        <input
          id=${field}
          part="field"
          type="text"
          autocomplete="off"
          spellcheck="false"
          .value=${draft?.text ?? shownTime(timeOf(field, clip))}
          ?readonly=${!clip?.editable}
          aria-invalid=${isRefused ? 'true' : nothing}
          aria-describedby=${isRefused ? `${field}-problem` : nothing}
          @input=${(event: Event) => this._onInput(field, event)}
          @blur=${(event: FocusEvent) => this._onBlur(field, event)}
          @keydown=${(event: KeyboardEvent) => this._onKeyDown(field, event)}
        />
        <span class="message-space" data-message=${notATime}>${problem}</span>
      </span>
    </span>`;
  }

  private _button(
    word: string,
    clip: ClipFacts | null,
    isAvailable: boolean,
    press: (host: ClipControlsHost, clipId: ClipId) => void
  ): TemplateResult {
    const onClick = () => {
      if (this._host && clip) press(this._host, clip.clipId);
    };
    return html`<button
      part=${isAvailable ? 'button' : 'button unavailable'}
      type="button"
      aria-disabled=${isAvailable ? nothing : 'true'}
      @keydown=${ignoreHeldEnter}
      @click=${onClick}
    >
      ${word}
    </button>`;
  }

  protected override render(): TemplateResult {
    const clip = this._host?._selectedClip() ?? null;
    const text = this._host?._clipControlsText() ?? clipControlsText();
    const isEditable = clip?.editable === true;
    return html`<div class="panel" role="group" aria-labelledby="label name">
      <span id="label" class="spoken">${text.label}</span>
      <span id="name" part="name">${clip?.name ?? text.noClip}</span>
      ${this._field('start', clip, text.start, text.notATime)}
      ${this._field('length', clip, text.length, text.notATime)}
      <div class="buttons">
        ${STEPS.map((action) =>
          this._button(text[action], clip, isEditable, (host, clipId) =>
            host._clipEditing.step(clipId, action)
          )
        )}
        ${this._button(text.removeClip, clip, clip !== null, (host, clipId) =>
          host._removeClipAsEdit(clipId)
        )}
      </div>
    </div>`;
  }

  static override styles = css`
    :host {
      display: block;
    }
    :host([hidden]) {
      display: none;
    }
    /* On the text: a field has the space of its message below it. */
    .panel,
    .buttons,
    .field {
      display: flex;
      align-items: baseline;
      gap: 8px;
    }
    .panel,
    .buttons {
      flex-wrap: wrap;
    }
    .panel {
      padding: 8px 0;
    }
    /* Beside the fields while a few buttons fit there: a second line of them is
       then next to the space of the fields' messages, not below it. */
    .buttons {
      flex: 1 1 24rem;
    }
    .field {
      gap: 4px;
    }
    .input-and-message {
      display: flex;
      flex-direction: column;
    }
    /* Always as high as the message needs, as wide as the input: the focus
       leaves the field when a button is pressed, and a button that moved away
       then would miss its click. Generated content, not a hidden copy, which a
       search for the text would find. */
    .message-space {
      display: grid;
      width: 0;
      min-width: 100%;
      font-size: 0.875em;
      overflow-wrap: anywhere;
    }
    .message-space::before {
      content: attr(data-message);
      visibility: hidden;
    }
    .message-space::before,
    .message-space > * {
      grid-area: 1 / 1;
    }
    /* The whole name, on as many lines as it needs. */
    #name {
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    /* For a screen reader only: not display: none, which removes it for that too. */
    .spoken {
      position: absolute;
      width: 1px;
      height: 1px;
      margin: -1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    input,
    button {
      min-height: ${TARGET_SIZE};
      box-sizing: border-box;
      background: ${themeVar('--daw-controls-background')};
      color: ${themeVar('--daw-controls-text')};
      border: 1px solid currentColor;
      padding: 4px 8px;
      font: inherit;
    }
    ${FILLED_CONTROL_RING}
    input {
      width: 8em;
    }
    button {
      min-width: ${TARGET_SIZE};
      cursor: pointer;
    }
    /* Dimmed through the colour (the border is currentColor), not the
       opacity, which would fade the focus ring. */
    button:hover:not([aria-disabled='true']) {
      color: color-mix(in srgb, ${themeVar('--daw-controls-text')} 80%, transparent);
    }
    button[aria-disabled='true'] {
      color: color-mix(
        in srgb,
        ${themeVar('--daw-controls-text')} ${UNAVAILABLE_TRANSPORT_PERCENT},
        transparent
      );
      cursor: default;
    }
    /* !important: a page's own ::part(button) colour would be forced to that
       of an available button. */
    @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
      button[aria-disabled='true'] {
        color: GrayText !important;
      }
    }
  `;
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-clip-controls': DawClipControlsElement;
  }
}
