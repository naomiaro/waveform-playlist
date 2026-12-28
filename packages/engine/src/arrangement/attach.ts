/**
 * The points where something attaches to an arrangement: a context to decode
 * audio with, an engine's time base, the playback of an editor and the failures
 * a page is told of.
 *
 * They are reached through `Symbol.for` keys, not through `instanceof` or a
 * method name. An app whose own version of this package differs from the one
 * a library pins has two copies installed, and an arrangement made by one
 * copy must be playable by an engine of the other: `Symbol.for` gives both
 * copies the same key.
 *
 * The keys carry a version. An engine that finds the time-base key treats
 * the object as an arrangement of this version and uses it BY NAME: the
 * whole public `Arrangement` interface (every track, clip, mixer, recording
 * and history method it delegates to, `getTracks`, `getMixer`,
 * `takes`, `recordingTrackIds`, `undoLimit`,
 * the two version counters) and the internal `onChange(listener)` (with the
 * `ArrangementChange` and `ArrangementVersions` shapes and the
 * `removedTrackIds` of this version), `tempo`, `startTempoRefusal()` and
 * `startOverLimitWith()`, and the last two arguments of `setMusicalTime()`. A
 * change to any of that needs a new key, so that copies which do not agree
 * refuse each other instead of misreading each other.
 *
 * v2 (#843): the mixer setters take options and are undo steps, the history
 * holds the mix (`'restoreMix'`), and the arrangement has the take's mute
 * (`setTrackRecording`, `recordingTrackIds`, `'recording'`).
 *
 * v3 (#848): `addTrack(track, { index })` puts the track at a place in the order.
 *
 * v4 (#994): `addTrack` is no undo step unless `{ undoable: true }`, and
 * `addClip(trackId, clip, options)` is new: what the page or the app adds is
 * written into every saved state; `inTransaction` (read by a host, not by
 * the engine).
 *
 * v5 (#913): clip times are seconds (`start`, `duration`, `offset`,
 * `sourceDuration`), the edit methods take seconds, the time base has no
 * sample rate, and `recomputeStarts()` replaces `recomputeStartSamples()`.
 *
 * v6 (#1233): the clip methods take a clip id and no track id
 * (`removeClip(clipId, options)`, `moveClip`, `trimClip`, `splitClip`,
 * `getClipBounds`, `constrainTrimDelta`).
 *
 * v7 (#1294): the arrangement holds the running takes (`takes`, `addTake`),
 * `setTrackRecording` is gone, `'recording'` says whether the mute changed,
 * and the arrangement knows whether it plays (the playback key).
 *
 * v8: the playback key's `latency` is one number of seconds, and a player's says
 * what the app gave apart from what the browser reports.
 *
 * v9: `takeTrackIds`, the tracks a take keeps, which the hosts read (`trackRemovalRefusal`).
 *
 * v10: a take says when its capture began (`captureStart`) and a player's
 * `latency` how far it has played, and the playback key has `skip` for `latency`.
 *
 * v11 (#1376): a change says which tracks it took away: `onChange` hands its
 * listener `removedTrackIds` as a third argument, and the `subscribe` info has
 * the field. The engine reads the first, the editors read the second.
 *
 * v12: the arrangement owns the tempos and time signatures (`musicalTime`,
 * `tempo`) and converts by itself: a time base has no conversions any more, it
 * is told the time (`tellTime`), and `recomputeStarts()` is gone.
 *
 * v13: a tempo change tells the engine and the editor how a place that stays on
 * its beat moves (`followTempo(moved)`), and `setMusicalTime()` has a third
 * argument, for the tempo an engine is built with.
 *
 * v14: `musicalTime` says its own `ppqn`, and the playback key has none.
 *
 * v15: MIDI clips hold their window in ticks (`durationTicks`, `offsetTicks`) and
 * their notes in beats, `startOverLimitWith()` takes the whole tempo, and
 * `setMusicalTime()` has its options second.
 *
 * v16: the song is counted in beats: clips and `musicalTime` hold beats and no
 * ppqn, a time base has none, and `tempo` and `startOverLimitWith()` are core's
 * `SongTempo`.
 *
 * Not a new key (#826): `subscribe` listeners are called with `{ type }`. The
 * engine does not call `subscribe`, and a listener that takes no argument
 * works with either copy.
 */

import type { MusicalTime, Timebase, TrackId } from '@waveform-playlist/core';
import type { PlaybackLatency } from './takeSkip';
import type { RecordingTake } from './takes';
import type { Arrangement } from './types';

export const ARRANGEMENT_ATTACH_DECODE = Symbol.for(
  '@waveform-playlist/engine/arrangement/attach-decode/v16'
);
export const ARRANGEMENT_ATTACH_TIME_BASE = Symbol.for(
  '@waveform-playlist/engine/arrangement/time-base/v16'
);
/** Its own version: an arrangement without the point is played, and fails unannounced. */
export const ARRANGEMENT_FAILURES = Symbol.for('@waveform-playlist/engine/arrangement/failures/v1');
export const ARRANGEMENT_PLAYBACK = Symbol.for(
  '@waveform-playlist/engine/arrangement/playback/v16'
);

/** Where a place in seconds is once the tempo has changed: on the beat it was on. */
export type MoveWithTempo = (seconds: number) => number;

/** What a player tells the arrangement it plays: a take starts at rest, at the position. */
export interface ArrangementPlayback {
  /** Also true for a play that waits for its engine or the audio context. */
  isPlaying(): boolean;
  /** The playback position, or where the cursor rests, in seconds. */
  position(): number;
  /** The rate its view counts samples at. Left out by a player without a view. */
  sampleRate?(): number;
  /** Its zoom, in samples per pixel at that rate. Left out as `sampleRate`. */
  samplesPerPixel?(): number;
  /** How late what it plays is heard, and how far it has played; `null` while
   *  nothing plays. The engine says it, from its adapter; left out by the editor around it. */
  latency?(): PlaybackLatency | null;
  /** What audio tracks without a `timebase` go by, for a tempo that is set before
   *  the editor has its engine. Left out by the engine, which says it itself. */
  audioTimebase?(): Timebase;
  /** The tempo has changed, which it does only at rest: put what the editor holds
   *  in seconds (its cursor, its selection) where `moved` says. Called once the
   *  clips and the engine are there, before the change is announced. */
  followTempo?(moved: MoveWithTempo): void;
}

/** The arrangement's side of it. */
export interface ArrangementPlaybackPoint
  extends Omit<
    ArrangementPlayback,
    'sampleRate' | 'samplesPerPixel' | 'latency' | 'audioTimebase' | 'followTempo'
  > {
  sampleRate(): number | null;
  samplesPerPixel(): number | null;
  /** Of a take, or of the newest one on a track (no take on it: of what plays now). */
  skip(of: RecordingTake | TrackId): number;
  attach(playback: ArrangementPlayback): () => void;
  /** A player began to play or has stopped: what can be undone may be another. */
  changed(): void;
}

/** Something went wrong that the arrangement itself does not hold. */
export type ArrangementFailure =
  /** A take that was asked for: not started, or lost. `take`: the one given to
   *  `addTake()`; left out for a start that was refused before there was one. */
  | { readonly what: 'recording'; readonly error: Error; readonly take?: RecordingTake }
  /** With no take asked for: a refused permission, or a microphone that is gone. */
  | { readonly what: 'microphone'; readonly error: Error }
  /** A file refused before it became a track. */
  | { readonly what: 'file'; readonly name: string };

/** The arrangement's side of it. */
export interface ArrangementFailurePoint {
  report(failure: ArrangementFailure): void;
  attach(listener: (failure: ArrangementFailure) => void): () => void;
}

/** What an engine gives the arrangement it plays. */
export interface ArrangementTimeBase {
  /** What audio tracks without a `timebase` go by. Read when it is needed: it can change. */
  audioTimebase?(): Timebase;
  /** Play at `time` from now on. Called when the engine attaches and before
   *  `musicalTime` changes; when it throws, nothing has changed. */
  tellTime?(time: MusicalTime, caller?: string): void;
  /** The tempo has changed and the clips are on their beats: move what is not the
   *  arrangement's (the loop, the cursor). Called before the change is announced. */
  followTempo?(moved: MoveWithTempo): void;
  /** The engine's own playback; an editor around it says more (`attachPlayback`). */
  playback?: ArrangementPlayback;
}

export type GetDecodeContext = () => Promise<BaseAudioContext>;

interface AttachPoints {
  [ARRANGEMENT_ATTACH_DECODE]?: (getContext: GetDecodeContext) => () => void;
  [ARRANGEMENT_ATTACH_TIME_BASE]?: (timeBase: ArrangementTimeBase) => () => void;
  readonly [ARRANGEMENT_PLAYBACK]?: ArrangementPlaybackPoint;
  readonly [ARRANGEMENT_FAILURES]?: ArrangementFailurePoint;
}

function attachPoints(value: unknown): AttachPoints {
  return (typeof value === 'object' && value !== null ? value : {}) as AttachPoints;
}

/**
 * For the errors that refuse an arrangement: its app may have called
 * `createArrangement()`, of a copy with other keys. dawcore's
 * `arrangement-swap.ts` has the same sentence; its test compares the two.
 */
export const OTHER_VERSION_REFUSED =
  'One made by another installed version of @waveform-playlist/engine is refused too: ' +
  '`npm ls @waveform-playlist/engine` lists them.';

/** True for an arrangement made by `createArrangement()`, of this copy of the package or another. */
export function isArrangement(value: unknown): boolean {
  return typeof attachPoints(value)[ARRANGEMENT_ATTACH_TIME_BASE] === 'function';
}

/**
 * Give an arrangement the audio context its sources are decoded with.
 * Nothing is fetched before; the sources its clips name are pending
 * meanwhile. `getContext` is called for each load, so it may resume or
 * create the context when the first one is needed.
 *
 * Returns the function that takes the context away again: the loads in
 * flight are aborted and start again at the next attach; what is loaded
 * stays. One context at a time: a second attach warns and replaces the first.
 *
 * An `EditorEngine` with an adapter does this itself with the adapter's
 * context (see its `attachDecodeContext` option).
 */
export function attachDecodeContext(
  arrangement: Arrangement,
  getContext: GetDecodeContext
): () => void {
  const attach = attachPoints(arrangement)[ARRANGEMENT_ATTACH_DECODE];
  if (typeof attach !== 'function') {
    throw new Error(
      '[waveform-playlist] attachDecodeContext: the first argument must be an arrangement ' +
        `made by createArrangement(). ${OTHER_VERSION_REFUSED}`
    );
  }
  return attach.call(arrangement, getContext);
}

/**
 * Internal, for the engine: give an arrangement (one `isArrangement` is true
 * for) its time base. Returns the function that detaches; with `true` it also
 * puts back what the attach has changed.
 */
export function attachTimeBase(
  arrangement: object,
  timeBase: ArrangementTimeBase
): (isUndone?: boolean) => void {
  const attach = (arrangement as Required<AttachPoints>)[ARRANGEMENT_ATTACH_TIME_BASE];
  return attach.call(arrangement, timeBase);
}

/**
 * For the two editors: tell an arrangement how the editor around its engine
 * plays, plays that still wait included. Returns the function that detaches.
 */
export function attachPlayback(
  arrangement: Arrangement,
  playback: ArrangementPlayback
): () => void {
  return attachPoints(arrangement)[ARRANGEMENT_PLAYBACK]?.attach(playback) ?? (() => {});
}

/**
 * For who plays an arrangement: `isPlaying()` says something else now. An undo
 * that sets another tempo is there at rest only.
 */
export function playStateChanged(arrangement: Arrangement): void {
  attachPoints(arrangement)[ARRANGEMENT_PLAYBACK]?.changed?.();
}

/**
 * For a capture or a file loader, which can run outside the editor: tell the
 * editor that plays the arrangement what went wrong, so that it announces it.
 * Nothing without one.
 */
export function announceFailure(arrangement: Arrangement, failure: ArrangementFailure): void {
  attachPoints(arrangement)[ARRANGEMENT_FAILURES]?.report(failure);
}

/** Internal, for `announceArrangement`: hear what `announceFailure` tells. */
export function attachFailures(
  arrangement: Arrangement,
  listener: (failure: ArrangementFailure) => void
): () => void {
  return attachPoints(arrangement)[ARRANGEMENT_FAILURES]?.attach(listener) ?? (() => {});
}

/** Whether something plays the arrangement, or is about to. */
export function isPlaybackRunning(arrangement: Arrangement): boolean {
  return attachPoints(arrangement)[ARRANGEMENT_PLAYBACK]?.isPlaying() ?? false;
}

/**
 * For a capture: where a take that begins to record now is on the timeline,
 * in seconds. The playback position (the overdub may have begun first), or
 * the cursor; 0 while nothing plays the arrangement. A take that is `'starting'`
 * is placed there for `takeSkip()`: read it as the capture begins, before the
 * take's phase becomes `'recording'`.
 */
export function takePosition(arrangement: Arrangement): number {
  return attachPoints(arrangement)[ARRANGEMENT_PLAYBACK]?.position() ?? 0;
}

/**
 * For a capture whose preview an editor draws: the rate that editor counts
 * samples at, which can differ from the rate of the context that records.
 * `null` while no player says one.
 */
export function playbackSampleRate(arrangement: Arrangement): number | null {
  return attachPoints(arrangement)[ARRANGEMENT_PLAYBACK]?.sampleRate() ?? null;
}

/** The zoom of that editor, in samples per pixel at `playbackSampleRate`; `null` likewise. */
export function playbackSamplesPerPixel(arrangement: Arrangement): number | null {
  return attachPoints(arrangement)[ARRANGEMENT_PLAYBACK]?.samplesPerPixel() ?? null;
}

/**
 * For a capture and the preview of a take: how much to skip at its start, in
 * seconds (core's `latencySamples` gives the samples), so that it lands where it
 * was heard. Two parts:
 *
 * - what was captured before the playback began (`RecordingTake.captureStart`),
 *   a count-in included; a capture that began later than the playback counts
 *   against the look-ahead;
 * - how late the musician hears the playback: the adapter's `lookAhead`, and
 *   the round trip the app gave it, else its output latency, as the adapter had
 *   them when the playback began.
 *
 * While the playback has not begun (a count-in) it is more than was captured:
 * there is nothing to show yet, and nothing to keep of a take stopped then. 0 for
 * a take without playback. The same for the whole take once both are known,
 * so ask while it runs, with each message of the capture, and before the take
 * is removed.
 *
 * @param of The take given to `addTake()`, or, for a preview, the id of the
 *   track it is on: then the newest take there, or the latency of what plays
 *   now when there is none.
 */
export function takeSkip(arrangement: Arrangement, of: RecordingTake | TrackId): number {
  return attachPoints(arrangement)[ARRANGEMENT_PLAYBACK]?.skip(of) ?? 0;
}
