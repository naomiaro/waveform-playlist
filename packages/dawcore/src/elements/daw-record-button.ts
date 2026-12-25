import { html, css, nothing, unsafeCSS } from 'lit';
import { FORCED_COLORS_QUERY } from '@waveform-playlist/core';
import type { PropertyValues } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { DawTransportButton } from './daw-transport-button';
import { TransportStateController } from '../controllers/transport-state-controller';
import { warnNoTargetOnce, warnUnsupportedOnce } from '../utils/transport-capability';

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
      button[data-recording] {
        color: #d08070;
        border-color: #d08070;
        background: rgba(208, 128, 112, 0.15);
      }
      /* Unavailable during a take, and drawn as recording rather than dimmed. */
      button[data-recording] ::slotted(*) {
        color: inherit;
        opacity: 1;
      }
      @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
        button[data-recording] {
          color: GrayText;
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
