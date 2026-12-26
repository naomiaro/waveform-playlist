/**
 * The takes that are being recorded into an arrangement (#1294). The capture
 * (a microphone hook, a recording controller) adds its take when it starts
 * and removes it when it is over; the playback controls reach the take
 * through the arrangement. Outside the history, like the take's mute.
 */
import type { ValueSource, TrackId } from '@waveform-playlist/core';
import { TakeSkip, type PlaybackLatency } from './takeSkip';

/**
 * - `'starting'`: asked for, not capturing yet (a permission, a worklet).
 * - `'recording'`: it captures. A take cannot be paused (maintainer).
 * - `'stopping'`: it captures nothing more and is being saved, or its start
 *   was cancelled or failed.
 */
export type TakePhase = 'starting' | 'recording' | 'stopping';

/** A take, and how the playback controls end it. */
export interface RecordingTake {
  /** The track the take is recorded onto. */
  readonly trackId: TrackId;
  /** Written by the capture only. */
  readonly phase: ValueSource<TakePhase>;
  /**
   * When its first sample was captured, in seconds on the clock of the audio
   * context that captures; `null` before that. A capture knows it from its
   * worklet (`currentFrame`). What was captured before the playback began is
   * skipped by it (`takeSkip`); without it (`null` for the whole take) the
   * clip lands late by that much.
   */
  captureStart(): {
    readonly context: Pick<BaseAudioContext, 'currentTime'>;
    readonly time: number;
  } | null;
  /**
   * End the take and save it; while `'starting'`, cancel the start. Resolves
   * when that is done; a second call returns the same promise.
   */
  stop(): Promise<void>;
}

interface HeldTake {
  readonly take: RecordingTake;
  /** It has captured: its track plays muted until it is removed. */
  readonly recorded: boolean;
  /** What its preview and its clip skip. */
  readonly skip: TakeSkip;
}

const EMPTY_TAKES: readonly RecordingTake[] = Object.freeze([]);
const EMPTY_IDS: ReadonlySet<TrackId> = new Set();

/** The tracks of `held`: `previous` itself while they are the same ones. */
function trackIdsOf(
  held: readonly HeldTake[],
  previous: ReadonlySet<TrackId>
): ReadonlySet<TrackId> {
  const ids = new Set(held.map(({ take }) => take.trackId));
  if (ids.size === previous.size && [...ids].every((id) => previous.has(id))) return previous;
  return ids.size > 0 ? ids : EMPTY_IDS;
}

/** The takes of one arrangement, and the lists derived from them. */
export class Takes {
  private _held: readonly HeldTake[] = [];
  private _running: readonly RecordingTake[] = EMPTY_TAKES;
  private _trackIds: ReadonlySet<TrackId> = EMPTY_IDS;
  private _heldTrackIds: ReadonlySet<TrackId> = EMPTY_IDS;

  /**
   * `changed`: a take was added, removed or changed its phase. `latencyNow`: of
   * what plays now, `null` while nothing does.
   */
  constructor(
    private readonly _changed: (trackId: TrackId, idsChanged: boolean) => void,
    private readonly _latencyNow: () => PlaybackLatency | null
  ) {}

  /** The takes that are not stopping. The same array until it changes. */
  get running(): readonly RecordingTake[] {
    return this._running;
  }

  /** Of a take, or of the newest one on a track, one that is being saved included. */
  skipOf(of: RecordingTake | TrackId): number | null {
    const own = this._held.filter(
      ({ take }) => (typeof of === 'string' ? take.trackId : take) === of
    );
    return own.length > 0 ? own[own.length - 1].skip.get() : null;
  }

  /** Where a capture that begins now lies: the last one asked for is where a take that starts is placed. */
  place(position: number): void {
    for (const { take, skip } of this._held) {
      if (take.phase.getSnapshot() === 'starting') skip.place(position);
    }
  }

  /** Playback has begun: what the app has given is the takes', asked for or not. */
  beginSkip(): void {
    for (const { skip } of this._held) skip.begin();
  }

  /** Playback is about to stop or to move: a take reads what it skips, asked for or not. */
  readSkip(): void {
    for (const { skip } of this._held) skip.get();
  }

  /** The tracks of the takes that have captured. The same Set until it changes. */
  get trackIds(): ReadonlySet<TrackId> {
    return this._trackIds;
  }

  /** The tracks of all the takes, one that starts or is being saved included. The same Set until it changes. */
  get heldTrackIds(): ReadonlySet<TrackId> {
    return this._heldTrackIds;
  }

  add(take: RecordingTake): () => void {
    const isHeld = () => this._held.some((held) => held.take === take);
    if (isHeld()) throw new Error('[waveform-playlist] addTake: this take was added already.');
    const skip = new TakeSkip(this._latencyNow, () => take.captureStart());
    this._held = [
      ...this._held,
      { take, recorded: take.phase.getSnapshot() === 'recording', skip },
    ];
    const unsubscribe = take.phase.subscribe((phase) => {
      if (!isHeld()) return;
      if (phase === 'stopping') skip.end();
      if (phase === 'recording') {
        skip.capturing();
        this._held = this._held.map((held) =>
          held.take === take && !held.recorded ? { ...held, recorded: true } : held
        );
      }
      this._derive(take.trackId);
    });
    this._derive(take.trackId);
    return () => {
      unsubscribe();
      if (!isHeld()) return;
      this._held = this._held.filter((held) => held.take !== take);
      this._derive(take.trackId);
    };
  }

  private _derive(trackId: TrackId): void {
    const running = this._held
      .map((held) => held.take)
      .filter((take) => take.phase.getSnapshot() !== 'stopping');
    const sameTakes =
      running.length === this._running.length && running.every((t, i) => t === this._running[i]);
    if (!sameTakes) this._running = running.length > 0 ? Object.freeze(running) : EMPTY_TAKES;

    this._heldTrackIds = trackIdsOf(this._held, this._heldTrackIds);
    const before = this._trackIds;
    this._trackIds = trackIdsOf(
      this._held.filter((h) => h.recorded),
      before
    );
    this._changed(trackId, this._trackIds !== before);
  }
}

/**
 * End every running take of an arrangement, and save it; one that is still
 * starting is cancelled. What a pause or a stop of playback does to them, in
 * both editors (maintainer). A take that throws does not keep the others.
 *
 * @param takes Those that ran when the pause or stop was asked for: what it
 *   reports on its way can make the app start another, which goes on. One of
 *   them that is over by now is left alone.
 */
export function endTakes(
  arrangement: { readonly takes: readonly RecordingTake[] },
  takes: readonly RecordingTake[] = arrangement.takes
): void {
  const report = (err: unknown) => {
    console.warn('[waveform-playlist] The take could not be ended: ' + String(err));
  };
  for (const take of takes) {
    if (!arrangement.takes.includes(take)) continue;
    try {
      take.stop().catch(report);
    } catch (err) {
      report(err);
    }
  }
}
