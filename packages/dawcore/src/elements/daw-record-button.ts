import { html, css, nothing } from 'lit';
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
  /** The target's `canPlay` (#1203): a take does not start before its first ready. */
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
    `,
  ];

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

  /** Before the target's first ready a take would be refused (#1203). */
  private get _notReady(): boolean {
    return !this._isRecording && !this._transport.state.canPlay;
  }

  protected override get _unavailable(): boolean {
    return super._unavailable || this._notReady;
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

  private _onClick(event: Event) {
    this._transport.sync();
    this._transport.refreshCanPlay();
    // Unavailable: the button keeps focus (`aria-disabled`, #726), so the
    // press is ignored here and its click stops at the button. A target that
    // cannot record (such as <daw-player>) is explained once; one that is not
    // ready yet (#1203) becomes available at its `daw-ready`.
    if (this._unavailable) {
      event.stopPropagation();
      if (!this._notReady) warnUnsupportedOnce(this, DawRecordButtonElement.requiredTargetMethods);
      return;
    }
    // Start-only — stop is handled by the stop button
    if (this._isRecording) return;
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
