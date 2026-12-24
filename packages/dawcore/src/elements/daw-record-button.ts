import { html, css, nothing, unsafeCSS } from 'lit';
import { FORCED_COLORS_QUERY, FORCED_SYSTEM_COLORS } from '@waveform-playlist/core';
import type { PropertyValues } from 'lit';
import { customElement, state } from 'lit/decorators.js';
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

  @state() private _isRecording = false;
  /** The target's `canPlay` (#1203) and playback: a take does not start before
   *  its first ready, nor while it plays (maintainer, #1294). */
  private readonly _transport = new TransportStateController(this, () => this.target);
  private _targetRef: HTMLElement | null = null;
  /** The listeners on `_targetRef`, aborted when the target changes or the button disconnects. */
  private _targetListeners: AbortController | null = null;
  private _onStart = () => {
    this._isRecording = true;
  };
  private _onComplete = () => {
    this._isRecording = false;
  };
  private _onError = () => {
    this._isRecording = false;
  };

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
        button[aria-pressed='true'] {
          forced-color-adjust: none;
          background: ${unsafeCSS(FORCED_SYSTEM_COLORS.pressedFill)};
          border-color: ${unsafeCSS(FORCED_SYSTEM_COLORS.pressedFill)};
          color: ${unsafeCSS(FORCED_SYSTEM_COLORS.pressedText)};
        }
        button[aria-pressed='true'] ::slotted(*) {
          color: ${unsafeCSS(FORCED_SYSTEM_COLORS.pressedText)};
        }
        /* The opt-out keeps the browser's ring in its normal colour. */
        button[aria-pressed='true']:focus-visible {
          outline: 2px solid ${unsafeCSS(FORCED_SYSTEM_COLORS.focusRing)};
          outline-offset: 1px;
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
  }

  connectedCallback() {
    super.connectedCallback();
    // Defer so <daw-transport for="..."> and the target editor are resolved
    requestAnimationFrame(() => {
      if (!this.isConnected) return;
      this._ensureTargetListeners();
    });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._cleanupListeners();
  }

  protected override updated(changed: PropertyValues) {
    // The base sets :state(unavailable) (#726).
    super.updated(changed);
    // Re-resolve on every render (pointerenter triggers one via the base
    // class) — a target that upgrades/appears after the one-shot
    // connectedCallback rAF would otherwise never get the recording-state
    // listeners: the button starts recordings it can't reflect (#573).
    this._ensureTargetListeners();
  }

  private _ensureTargetListeners() {
    const target = this.target;
    if (target === this._targetRef) return;
    this._cleanupListeners();
    if (!target) return;
    this._targetRef = target;
    // A take that ended while this button heard nothing of the target.
    if ((target as { isRecording?: boolean }).isRecording === false) this._isRecording = false;
    this._targetListeners = new AbortController();
    const { signal } = this._targetListeners;
    target.addEventListener('daw-recording-start', this._onStart, { signal });
    target.addEventListener('daw-recording-complete', this._onComplete, { signal });
    target.addEventListener('daw-recording-error', this._onError, { signal });
  }

  private _cleanupListeners() {
    if (this._targetRef) {
      this._targetListeners?.abort();
      this._targetListeners = null;
      this._targetRef = null;
    }
  }

  /** The target still saves a take, which its arrangement lists no longer. A
   *  target that does not say so is read from its events. */
  private get _isSaving(): boolean {
    const { isRecording = this._isRecording } = (this.target ?? {}) as { isRecording?: boolean };
    return isRecording;
  }

  /** A press would start nothing now: before the target's first ready (#1203),
   *  while it plays or a play waits, and during a take (#1294) until it is
   *  saved, which `data-recording` shows. */
  private get _refused(): boolean {
    const { canPlay, phase, starting, recording } = this._transport.state;
    return this._isSaving || recording || !canPlay || phase === 'playing' || starting;
  }

  protected override get _unavailable(): boolean {
    return super._unavailable || this._refused;
  }

  render() {
    return html`
      <button
        part="button"
        aria-pressed=${this._isRecording ? 'true' : 'false'}
        aria-disabled=${this._unavailable ? 'true' : nothing}
        ?data-recording=${this._isRecording}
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
    this._transport.sync();
    this._transport.refreshCanPlay();
    if (!this._unavailable) return;
    event.stopImmediatePropagation();
    if (!this._refused) warnUnsupportedOnce(this, DawRecordButtonElement.requiredTargetMethods);
  };

  private _onClick() {
    const target = this.target;
    // Stale-render race guard: the target can vanish between render and click.
    if (!target) {
      warnNoTargetOnce(this);
      return;
    }
    // Guarantee state listeners exist for any recording this button starts
    // (covers programmatic clicks that never trigger a re-render).
    this._ensureTargetListeners();
    target.startRecording(target.recordingStream);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-record-button': DawRecordButtonElement;
  }
}
