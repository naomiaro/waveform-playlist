import { html, css, nothing, unsafeCSS } from 'lit';
import { FORCED_COLORS_QUERY, FORCED_SYSTEM_COLORS } from '@waveform-playlist/core';
import { customElement } from 'lit/decorators.js';
import { DawTransportButton } from './daw-transport-button';
import { themeVar } from '../styles/theme';
import { TOGGLE_RING_OFFSET } from '../styles/track-button-look';
import { TransportStateController } from '../controllers/transport-state-controller';
import { warnNoTargetOnce, warnUnsupportedOnce } from '../utils/transport-capability';

/**
 * Records a take on the target. A toggle (`aria-pressed`): its name stays
 * "Record", and it is pressed and filled while a take runs, as Mute and Solo
 * are when on (#481). It is unavailable then: Stop ends the take.
 */
@customElement('daw-record-button')
export class DawRecordButtonElement extends DawTransportButton {
  protected static override requiredTargetMethods: readonly string[] = [
    'startRecording',
    'stopRecording',
  ];

  /** The target's takes, `canPlay` (#1203) and playback: a take does not start
   *  before its first ready, nor while it plays (maintainer, #1294). */
  private readonly _transport = new TransportStateController(this, () => this.target);

  static override styles = [
    DawTransportButton.styles,
    css`
      /* A take shows as a solid fill, not by a colour of the word alone. */
      button[aria-pressed='true'] {
        background: ${themeVar('--daw-controls-record-color')};
        border-color: ${themeVar('--daw-controls-record-color')};
        color: ${themeVar('--daw-controls-pressed-text')};
      }
      /* Unavailable during a take, and drawn as recording rather than dimmed. */
      button[aria-pressed='true'] ::slotted(*) {
        color: inherit;
        opacity: 1;
      }
      /* A toggle's ring outside its fill, as Mute's and Solo's. */
      button[aria-pressed]:focus-visible {
        outline-offset: ${TOGGLE_RING_OFFSET};
      }
      @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
        /* The opt-out would let a page's ::part(button) colours through:
           hence the !important, as in React's BaseControlButton. */
        button[aria-pressed='true'] {
          forced-color-adjust: none !important;
          background: ${unsafeCSS(FORCED_SYSTEM_COLORS.pressedFill)} !important;
          border-color: ${unsafeCSS(FORCED_SYSTEM_COLORS.pressedFill)} !important;
          color: ${unsafeCSS(FORCED_SYSTEM_COLORS.pressedText)} !important;
        }
        button[aria-pressed='true'] ::slotted(*) {
          color: ${unsafeCSS(FORCED_SYSTEM_COLORS.pressedText)};
        }
        /* The opt-out keeps the browser's ring in its normal colour. */
        button[aria-pressed='true']:focus-visible {
          outline: 2px solid ${unsafeCSS(FORCED_SYSTEM_COLORS.focusRing)} !important;
          outline-offset: 1px !important;
        }
      }
    `,
  ];

  constructor() {
    super();
    // Before the page can add a listener to the element: an unavailable
    // button's press reaches no listener of the element, also a page's own
    // capture listener that would take the press over.
    this.addEventListener('click', this._stopUnavailablePress, { capture: true });
    this.addEventListener('keydown', this._explainUnsupported);
  }

  /** A press would start nothing now: before the target's first ready (#1203),
   *  while it plays or a play waits, and during a take (#1294) until it is
   *  saved, which `aria-pressed` shows. */
  private get _refused(): boolean {
    const { canPlay, phase, starting, recording, captured } = this._transport.state;
    return captured || recording || !canPlay || phase === 'playing' || starting;
  }

  protected override get _unavailable(): boolean {
    return super._unavailable || this._refused;
  }

  render() {
    return html`
      <button
        part="button"
        aria-pressed=${this._transport.state.captured ? 'true' : 'false'}
        aria-disabled=${this._unavailable ? 'true' : nothing}
        @click=${this._onClick}
      >
        <slot>Record</slot>
      </button>
    `;
  }

  /** The button keeps focus while it is unavailable (`aria-disabled`, #726),
   *  so its press is ignored here. A target that cannot record (such as
   *  <daw-player>) is explained once; one that is not ready yet (#1203), that
   *  plays or records (#1294), becomes available again. */
  private _stopUnavailablePress = (event: Event) => {
    if (!this._unavailable) return;
    event.stopImmediatePropagation();
    this._explainUnsupported();
  };

  /** Also from a key, which makes no click on an unavailable button. */
  private _explainUnsupported = (event?: KeyboardEvent) => {
    if (event && event.key !== ' ' && event.key !== 'Enter') return;
    if (!this._unavailable || this._refused) return;
    warnUnsupportedOnce(this, DawRecordButtonElement.requiredTargetMethods);
  };

  private _onClick() {
    const target = this.target;
    // Stale-render race guard: the target can vanish between render and click.
    if (!target) {
      warnNoTargetOnce(this);
      return;
    }
    target.startRecording(target.recordingStream);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-record-button': DawRecordButtonElement;
  }
}
