import type { ReactiveController, ReactiveControllerHost } from 'lit';
import type { Arrangement } from '@waveform-playlist/engine';

/** Where playback is, as a transport control sees it from its target's events. */
export type TransportPhase = 'stopped' | 'playing' | 'paused';

export interface TransportState {
  phase: TransportPhase;
  /**
   * A take is starting or recording: the target's `arrangement.takes`, one the
   * page added itself included (#1294). A target without an arrangement is
   * read from its `isRecording`, again before each render, else from its
   * events (`daw-recording-start` until complete or error).
   */
  recording: boolean;
  /**
   * A take has begun to capture and is not saved yet (`readCaptured()`).
   * Without an arrangement, as `recording`.
   */
  captured: boolean;
  /**
   * A play would start: the target's `canPlay` (#1203), read again at its
   * `daw-ready` and `daw-arrangement-change`; a target without `canPlay`
   * (`<daw-player>`, a duck-typed one) counts as able to play.
   */
  canPlay: boolean;
  /** A play waits for the audio context (`<daw-editor>` only): Pause and Stop cancel it. */
  starting: boolean;
}

interface TransportTarget extends HTMLElement {
  isPlaying?: boolean;
  isPaused?: boolean;
  isRecording?: boolean;
  canPlay?: boolean;
  arrangement?: Pick<Arrangement, 'takes' | 'recordingTrackIds' | 'subscribe'>;
  /** `<daw-editor>`'s own take, whichever arrangement it is saved into. */
  _holdsCapture?: boolean;
  isStarting?: boolean;
}

/** The target's `canPlay`; a target without one counts as able to play. */
function readCanPlay(target: TransportTarget): boolean {
  return typeof target.canPlay === 'boolean' ? target.canPlay : true;
}

/**
 * Whether the target holds a take that has captured and is not saved: one on
 * `arrangement`, the one it plays, or one it still saves into another. A take
 * a swap of `target.arrangement` ended stays with the arrangement it was
 * started on, so the one played now does not know of it: the editor says it.
 * Nothing of it is stored here: it is read again, never remembered.
 */
function readCaptured(
  target: TransportTarget,
  arrangement: NonNullable<TransportTarget['arrangement']>
): boolean {
  return arrangement.recordingTrackIds.size > 0 || target._holdsCapture === true;
}

/**
 * Follows a transport target's playback and recording state for a control
 * (#726): `<daw-play-pause-button>` names its press from it and
 * `<daw-stop-button>` is unavailable while it is stopped.
 *
 * - `daw-starting` → a play waits; `daw-play` → playing; `daw-pause` → paused;
 *   `daw-stop` and `daw-ended` (the player's end of audio) → stopped.
 * - A take on the target's arrangement, or the recording events of a target
 *   without one, set `recording`.
 *
 * The target is resolved again before every render of the host (`hostUpdate`;
 * `DawTransportButton` renders one frame after it connects, on `pointerenter`
 * and on `focusin`: `<daw-transport for>` may resolve later, and the editor may
 * upgrade after the control, #573; and before each event of a press). A new
 * target starts from its own `isPlaying`, `isPaused` and `isRecording`. A
 * duck-typed target without `isPaused` cannot say it is paused: a reconnect of
 * the control keeps "paused", a swap reads such a target as stopped.
 */
export class TransportStateController implements ReactiveController {
  private _state: TransportState = {
    phase: 'stopped',
    recording: false,
    captured: false,
    canPlay: true,
    starting: false,
  };
  private _target: TransportTarget | null = null;
  /**
   * The last target attached to, kept across a gap with none and across a
   * disconnect of the control: A, then none, then B is a swap; A, then a
   * reconnect, then A again is not.
   */
  private _lastTarget: TransportTarget | null = null;
  private _listeners: AbortController | null = null;
  /** The arrangement whose takes are followed, and what stops that. */
  private _arrangement: TransportTarget['arrangement'];
  private _unfollowTakes: () => void = () => {};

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
    // its first ready). A duck-typed target's `canPlay` and `isRecording` can
    // change with no event: each render reads them again.
    this._sync();
    this._readTakes();
    this._refresh();
  }

  hostDisconnected(): void {
    // A reconnect of the control keeps the state: the same target may still
    // be playing, and its events resume on the next sync.
    this._detach();
  }

  /** Attach to the current target if it changed. */
  private _sync(): void {
    const target = this._resolveTarget() as TransportTarget | null;
    if (!target) {
      this._detach();
      // Out of the page a control finds none, and keeps the state for its return.
      if (this._host.isConnected) this._letGo();
      return;
    }
    if (target === this._target) {
      // An editor that was upgraded since, or that plays another arrangement.
      this._followTakes();
      return;
    }
    this._detach();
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
      captured: recording,
      canPlay: readCanPlay(target),
      starting: target.isStarting === true,
    });
    this._listeners = new AbortController();
    const { signal } = this._listeners;
    const on = (name: string, apply: (state: TransportState) => TransportState) =>
      target.addEventListener(name, () => this._set(apply(this._state)), { signal });
    on('daw-starting', (s) => ({ ...s, starting: true }));
    on('daw-play', (s) => ({ ...s, phase: 'playing', starting: false }));
    on('daw-pause', (s) => ({ ...s, phase: 'paused', starting: false }));
    on('daw-stop', (s) => ({ ...s, phase: 'stopped', starting: false }));
    on('daw-ended', (s) => ({ ...s, phase: 'stopped', starting: false }));
    // With an arrangement its takes say it.
    const setRecording = (is: boolean) => (s: TransportState) =>
      this._arrangement ? s : { ...s, recording: is, captured: is };
    on('daw-recording-start', setRecording(true));
    on('daw-recording-complete', setRecording(false));
    on('daw-recording-error', setRecording(false));
    // A take is saved after its event, and one that a swap left with another
    // arrangement tells nobody else: the render reads the target again.
    for (const name of ['daw-recording-complete', 'daw-recording-error']) {
      target.addEventListener(name, () => this._host.requestUpdate(), { signal });
    }
    on('daw-ready', (s) => ({ ...s, canPlay: readCanPlay(target) }));
    on('daw-arrangement-change', (s) => ({ ...s, canPlay: readCanPlay(target) }));
    target.addEventListener('daw-arrangement-change', () => this._followTakes(), { signal });
    this._followTakes();
  }

  private _followTakes(): void {
    const played = this._target?.arrangement;
    const arrangement = typeof played?.subscribe === 'function' ? played : undefined;
    if (arrangement === this._arrangement) return;
    this._unfollowTakes();
    this._arrangement = arrangement;
    if (!arrangement) return;
    this._unfollowTakes = arrangement.subscribe(() => this._readTakes());
    this._readTakes();
  }

  private _readTakes(): void {
    const { _target: target, _arrangement: arrangement } = this;
    if (!target || !arrangement) return;
    this._set({
      ...this._state,
      recording: arrangement.takes.length > 0,
      captured: readCaptured(target, arrangement),
    });
  }

  /**
   * The page has no target: nothing plays, records or is waited for, so a
   * press reaches the control's "no target" warning. "Paused" is kept, for a
   * target without `isPaused` that comes back.
   */
  private _letGo(): void {
    const { phase } = this._state;
    this._set({
      phase: phase === 'playing' ? 'stopped' : phase,
      recording: false,
      captured: false,
      canPlay: true,
      starting: false,
    });
  }

  private _refresh(): void {
    const { _target: target, _state: state } = this;
    if (!target) return;
    const canPlay = readCanPlay(target);
    // With an arrangement its takes say it.
    const says = this._arrangement ? undefined : target.isRecording;
    if (typeof says !== 'boolean') this._set({ ...state, canPlay });
    else this._set({ ...state, canPlay, recording: says, captured: says });
  }

  private _set(next: TransportState): void {
    const prev = this._state;
    if (
      next.phase === prev.phase &&
      next.recording === prev.recording &&
      next.captured === prev.captured &&
      next.canPlay === prev.canPlay &&
      next.starting === prev.starting
    ) {
      return;
    }
    this._state = next;
    this._host.requestUpdate();
  }

  private _detach(): void {
    this._listeners?.abort();
    this._listeners = null;
    this._unfollowTakes();
    this._unfollowTakes = () => {};
    this._arrangement = undefined;
    this._target = null;
  }
}
