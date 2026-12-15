/**
 * The base of the track action buttons (`<daw-remove-track-button>`, and the
 * move button and the grip): a `<button part="control">` drawing its content,
 * else a glyph, and named by the editor's words. The button's content is the
 * default slot (an `<svg>` icon, a word); it does not replace the spoken name,
 * `label` does.
 *
 * One action path: `_act` is called from the inner button's event named by
 * `_actionEvent` (`click`, or `pointerdown` for the grip), after the enabled
 * state is read again at that moment (a click behind a redraw that has not
 * happened yet must not act on a track that is gone). While not enabled the
 * inner button carries `aria-disabled="true"` rather than `disabled`, so it
 * keeps focus (#726).
 */
import { LitElement, html, css, nothing, unsafeCSS } from 'lit';
import type { CSSResultGroup, PropertyValues } from 'lit';
import { property } from 'lit/decorators.js';
import { TrackLinkedElement } from './track-linked-element';
import { FORCED_COLORS_QUERY, readableText } from '@waveform-playlist/core';
import type { ResolvedTrackControlStrings } from './track-control-strings';

/**
 * The host rules every action button shares; a subclass whose inner button
 * looks different (the move buttons, the grip) uses these with its own
 * button rules instead of the base's `styles`.
 */
export const TRACK_ACTION_HOST_STYLES = css`
  :host {
    display: inline-flex;
  }
  :host([hidden]) {
    display: none;
  }
  /* The page's content slotted into an unavailable button is dimmed by an
     opacity of its own, which leaves the button's ring and border alone. It
     takes the button's full colour, so content in currentColor is not dimmed
     twice. */
  button[aria-disabled='true'] ::slotted(*) {
    color: var(--daw-controls-text, #c49a6c);
    opacity: 0.3;
  }
  /* Forced colours replace the dimmed colours of an unavailable button:
     GrayText, as a disabled native control is drawn (:host makes it win
     over the button rules that come after these). */
  @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
    :host button[aria-disabled='true'] {
      color: GrayText;
      border-color: GrayText;
    }
    :host button[aria-disabled='true'] ::slotted(*) {
      color: GrayText;
    }
  }
`;

export abstract class TrackActionButtonElement extends TrackLinkedElement {
  static shadowRootOptions: ShadowRootInit = {
    ...LitElement.shadowRootOptions,
    delegatesFocus: true,
  };

  /** The spoken name and title, replacing the strings' word for the track. */
  @property() label = '';

  /** What the slot shows when the page gives no content. */
  protected abstract readonly _glyph: string;
  /** The spoken name and title: the strings' word for `trackName` (never `''`). */
  protected abstract _spokenWord(strings: ResolvedTrackControlStrings, trackName: string): string;
  /** Whether the button is enabled beyond a state and an editor (read at render and at action time). */
  protected abstract _enabled(): boolean;
  /** The action, called from the inner button's `_actionEvent`. */
  protected abstract _act(e: Event): void;

  /** The inner button's event that acts. */
  protected readonly _actionEvent: 'click' | 'pointerdown' = 'click';

  static styles: CSSResultGroup = [
    TRACK_ACTION_HOST_STYLES,
    css`
      /* The glyph is dimmed through its colour, not the button's opacity,
         which would fade the focus ring: at rest 40 %, unavailable 30 %. */
      button {
        background: none;
        border: none;
        color: color-mix(in srgb, var(--daw-controls-text, #c49a6c) 40%, transparent);
        cursor: pointer;
        padding: 0 2px;
        font-size: 14px;
        line-height: 1;
      }
      button:hover:not([aria-disabled='true']),
      button:focus-visible:not([aria-disabled='true']) {
        color: var(--daw-controls-text, #c49a6c);
      }
      /* Slotted content fades with the glyph, by its own opacity. */
      button ::slotted(*) {
        color: var(--daw-controls-text, #c49a6c);
        opacity: 0.4;
      }
      button:hover:not([aria-disabled='true']) ::slotted(*),
      button:focus-visible:not([aria-disabled='true']) ::slotted(*) {
        opacity: 1;
      }
      button[aria-disabled='true'] {
        color: color-mix(in srgb, var(--daw-controls-text, #c49a6c) 30%, transparent);
        cursor: default;
      }
    `,
  ];

  private get _isEnabled(): boolean {
    return this._linkedHost !== null && this._state !== null && this._enabled();
  }

  private _on = (e: Event) => {
    if (!this._isEnabled) {
      // Unavailable (`aria-disabled`, #726): the press is ignored and its click
      // stops here, as a disabled button's does (a disabled button's
      // pointerdown still reaches the page, so that is left alone).
      if (e.type === 'click') e.stopPropagation();
      return;
    }
    if (e.type !== this._actionEvent) return;
    this._act(e);
  };

  protected updated(changed: PropertyValues): void {
    super.updated(changed);
    this._setState('unavailable', !this._isEnabled);
  }

  render() {
    const name =
      readableText(this.label) ??
      this._spokenWord(this._strings, this._trackName || this._strings.untitledTrack);
    return html`<button
      part="control"
      aria-label=${name}
      title=${name}
      aria-disabled=${this._isEnabled ? nothing : 'true'}
      @click=${this._on}
      @pointerdown=${this._on}
    >
      <slot><span aria-hidden="true">${this._glyph}</span></slot>
    </button>`;
  }
}
