import { LitElement, css, html, nothing, unsafeCSS } from 'lit';
import type { PropertyValues, TemplateResult } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import {
  clipControlsText,
  FORCED_COLORS_QUERY,
  formatAnnotationTime,
  ignoreHeldEnter,
  isComposingKey,
  readTypedTime,
} from '@waveform-playlist/core';
import type { ClipId, ClipStepAction } from '@waveform-playlist/core';
import type { ClipFacts } from '@waveform-playlist/engine';
import { clipControlsHostOf, type ClipControlsHost } from '../interactions/clip-controls-host';
import { themeVar } from '../styles/theme';
import { TARGET_SIZE, UNAVAILABLE_TRANSPORT_PERCENT } from '../styles/track-button-look';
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
  readonly isUnreadable: boolean;
}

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
  static override shadowRootOptions = { ...LitElement.shadowRootOptions, delegatesFocus: true };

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
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('for') && this.isConnected) this._relink();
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
    const { value } = event.target as HTMLInputElement;
    this._setDraft(field, { clipId: clip.clipId, text: value, isUnreadable: false });
  }

  /** What was typed goes to the editor; text that is no time stays, with a word about it. */
  private _handOver(field: FieldName): void {
    const clip = this._host?._selectedClip() ?? null;
    const draft = this._draftOf(field, clip);
    if (!clip || !draft) return;
    const time = readTypedTime(draft.text, field === 'start' ? clip.start : (clip.duration ?? 0));
    if (time.kind === 'unreadable') {
      this._setDraft(field, { ...draft, isUnreadable: true });
      return;
    }
    this._setDraft(field, undefined);
    if (time.kind === 'same') return;
    const editing = this._host?._clipEditing;
    if (field === 'start') editing?.setStart(clip.clipId, time.seconds);
    else editing?.setDuration(clip.clipId, time.seconds);
  }

  private _onKeyDown(field: FieldName, event: KeyboardEvent): void {
    if (isComposingKey(event)) return;
    if (event.key === 'Enter') {
      // The focus stays, and a form around the editor is not sent.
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
    const seconds = (field === 'start' ? clip?.start : clip?.duration) ?? null;
    const draft = this._draftOf(field, clip);
    const isUnreadable = draft?.isUnreadable === true;
    const shown = seconds === null ? '' : formatAnnotationTime(seconds);
    return html`<span class="field">
      <label for=${field}>${label}</label>
      <input
        id=${field}
        part="field"
        type="text"
        autocomplete="off"
        spellcheck="false"
        .value=${draft?.text ?? shown}
        ?readonly=${!clip?.editable}
        aria-invalid=${isUnreadable ? 'true' : nothing}
        aria-describedby=${isUnreadable ? `${field}-problem` : nothing}
        @input=${(event: Event) => this._onInput(field, event)}
        @blur=${() => this._handOver(field)}
        @keydown=${(event: KeyboardEvent) => this._onKeyDown(field, event)}
      />
      <span id=${`${field}-problem`} part="problem" role="alert"
        >${isUnreadable ? notATime : nothing}</span
      >
    </span>`;
  }

  private _button(
    word: string,
    clip: ClipFacts | null,
    isAvailable: boolean,
    press: (host: ClipControlsHost, clipId: ClipId) => void
  ): TemplateResult {
    const onClick = (event: Event) => {
      // An unavailable button's click reaches nothing, as a disabled one's.
      if (!isAvailable) event.stopPropagation();
      else if (this._host && clip) press(this._host, clip.clipId);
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
      ${STEPS.map((action) =>
        this._button(text[action], clip, isEditable, (host, clipId) =>
          host._clipEditing.step(clipId, action)
        )
      )}
      ${this._button(text.removeClip, clip, clip !== null, (host, clipId) =>
        host._removeClipAsEdit(clipId)
      )}
    </div>`;
  }

  static override styles = css`
    :host {
      display: block;
    }
    :host([hidden]) {
      display: none;
    }
    .panel,
    .field {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .field {
      gap: 4px;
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
