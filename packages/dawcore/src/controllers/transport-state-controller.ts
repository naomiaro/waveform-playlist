import type { ReactiveController, ReactiveControllerHost } from 'lit';

/** Where playback is, as a transport control sees it from its target's events. */
export type TransportPhase = 'stopped' | 'playing' | 'paused';

export interface TransportState {
  phase: TransportPhase;
  /** A take is being recorded (`daw-recording-start` until complete or error). */
  recording: boolean;
  /** The take is paused (`daw-recording-pause` until resume, complete or error). */
  recordingPaused: boolean;
  /**
   * A play would start: the target's `canPlay` (#1203), read again at its
   * `daw-ready` and `daw-arrangement-change`; a target without `canPlay`
   * (`<daw-player>`, a duck-typed one) counts as able to play.
   */
  canPlay: boolean;
}

interface TransportTarget extends HTMLElement {
  isPlaying?: boolean;
  isPaused?: boolean;
  isRecording?: boolean;
  isRecordingPaused?: boolean;
  canPlay?: boolean;
}

/** The target's `canPlay`; a target without one counts as able to play. */
function readCanPlay(target: TransportTarget): boolean {
  return typeof target.canPlay === 'boolean' ? target.canPlay : true;
}

/**
 * Follows a transport target's playback and recording state for a control
 * (#726): `<daw-play-pause-button>` names its press from it and
 * `<daw-stop-button>` is unavailable while it is stopped.
 *
 * - `daw-play` → playing; `daw-pause` → paused, only from playing (the
 *   editor's `pause()` announces a pause also when nothing plays);
 *   `daw-stop` and `daw-ended` (the player's end of audio) → stopped.
 * - The recording events set `recording` and `recordingPaused`.
 *
 * The target is resolved again before every render of the host (`hostUpdate`;
 * `DawTransportButton` renders one frame after it connects, on `pointerenter`
 * and on `focusin`: `<daw-transport for>` may resolve later, and the editor may
 * upgrade after the control, #573), and by a control's press (`sync()`), which
 * may come from a key with no render since a swap. A new target starts from its
 * own `isPlaying`, `isPaused`, `isRecording` and `isRecordingPaused`. A
 * duck-typed target without `isPaused` cannot say it is paused: a reconnect of
 * the control keeps "paused", a swap reads such a target as stopped.
 */
export class TransportStateController implements ReactiveController {
  private _state: TransportState = {
    phase: 'stopped',
    recording: false,
    recordingPaused: false,
    canPlay: true,
  };
  private _target: TransportTarget | null = null;
  /**
   * The last target attached to, kept across a gap with none and across a
   * disconnect of the control: A, then none, then B is a swap; A, then a
   * reconnect, then A again is not.
   */
  private _lastTarget: TransportTarget | null = null;
  private _listeners: AbortController | null = null;

  constructor(
    private readonly _host: ReactiveControllerHost & HTMLElement,
    private readonly _resolveTarget: () => HTMLElement | null
  ) {
    _host.addController(this);
  }

  get state(): TransportState {
    return this._state;
  }

  hostUpdate(): void {
    // Before the render, so what the target says goes into it rather than
    // asking for another render (a new target's `canPlay` is false before
    // its first ready). A target's `canPlay` can change with no event (a
    // duck-typed target): a render, a pointerenter or a focus reads it again.
    this.sync();
    this.refreshCanPlay();
  }

  hostDisconnected(): void {
    // A reconnect of the control keeps the state: the same target may still
    // be playing, and its events resume on the next sync.
    this._detach();
  }

  /** Attach to the current target if it changed. Safe to call at any time. */
  sync(): void {
    const target = this._resolveTarget() as TransportTarget | null;
    if (target === this._target) return;
    this._detach();
    if (!target) {
      // No target to wait for: a press reaches the control's "no target" warning.
      if (!this._state.canPlay) this._set({ ...this._state, canPlay: true });
      return;
    }
    const swapped = this._lastTarget !== null && target !== this._lastTarget;
    this._target = target;
    this._lastTarget = target;
    // The target's getters are the truth where it has them. Without them a
    // reconnect of the control keeps what it saw, a swap drops it (a replaced
    // editor never sends the events that would clear old state).
    const prev = this._state;
    const playing = target.isPlaying === true;
    const paused =
      typeof target.isPaused === 'boolean' ? target.isPaused : !swapped && prev.phase === 'paused';
    const recording =
      typeof target.isRecording === 'boolean' ? target.isRecording : !swapped && prev.recording;
    this._set({
      phase: playing ? 'playing' : paused ? 'paused' : 'stopped',
      recording,
      recordingPaused: recording && target.isRecordingPaused === true,
      canPlay: readCanPlay(target),
    });
    this._listeners = new AbortController();
    const { signal } = this._listeners;
    const on = (name: string, apply: (state: TransportState) => TransportState) =>
      target.addEventListener(name, () => this._set(apply(this._state)), { signal });
    on('daw-play', (s) => ({ ...s, phase: 'playing' }));
    on('daw-pause', (s) => (s.phase === 'playing' ? { ...s, phase: 'paused' } : s));
    on('daw-stop', (s) => ({ ...s, phase: 'stopped' }));
    on('daw-ended', (s) => ({ ...s, phase: 'stopped' }));
    on('daw-recording-start', (s) => ({ ...s, recording: true, recordingPaused: false }));
    on('daw-recording-complete', (s) => ({ ...s, recording: false, recordingPaused: false }));
    on('daw-recording-error', (s) => ({ ...s, recording: false, recordingPaused: false }));
    on('daw-recording-pause', (s) => ({ ...s, recordingPaused: true }));
    on('daw-recording-resume', (s) => ({ ...s, recordingPaused: false }));
    on('daw-ready', (s) => ({ ...s, canPlay: readCanPlay(target) }));
    on('daw-arrangement-change', (s) => ({ ...s, canPlay: readCanPlay(target) }));
  }

  /** Read the target's `canPlay` again: a control calls it before it decides a press. */
  refreshCanPlay(): void {
    if (this._target) this._set({ ...this._state, canPlay: readCanPlay(this._target) });
  }

  private _set(next: TransportState): void {
    const prev = this._state;
    if (
      next.phase === prev.phase &&
      next.recording === prev.recording &&
      next.recordingPaused === prev.recordingPaused &&
      next.canPlay === prev.canPlay
    ) {
      return;
    }
    this._state = next;
    this._host.requestUpdate();
  }

  private _detach(): void {
    this._listeners?.abort();
    this._listeners = null;
    this._target = null;
  }
}
