/**
 * The public face of an arrangement.
 */

import type {
  ArrangementEditKind,
  ArrangementTrack,
  TrackClip,
  ClipSource,
  DecidedPanLaw,
  LoadingClip,
  MusicalTime,
  NewMidiClip,
  NewTrack,
  ValueSource,
  ClipId,
  TrackId,
} from '@waveform-playlist/core';
import type { LoadSource } from './loadSource';
import type { ArrangementSourcesValue } from './sources';
import type { TrackMixerValues } from './mixer';
import type { RecordingTake } from './takes';

/** A clip's times, in seconds: what a trim is constrained by. */
export interface ClipBounds {
  offset: number;
  duration: number;
  start: number;
  sourceDuration: number;
}

export interface RemoveTrackOptions {
  /**
   * `false`: the removal is not an undo step, and the track is also taken
   * out of every undo and redo state, so no undo or redo brings it back.
   * For a track that should never have been there (a dropped file that could
   * not be decoded).
   */
  undoable?: boolean;
}

/** Options of `setMusicalTime`. */
export interface SetMusicalTimeOptions {
  /**
   * `true`: an undo step. In an open transaction (a MIDI file that brings its
   * tempos with its tracks) it comes before the step of the tracks, and an abort
   * takes back both. The undo brings back the tempos and time
   * signatures from before, unless others were set since. Left out: no step.
   */
  undoable?: boolean;
}

/** Options of `removeClip`. */
export interface RemoveClipOptions {
  /**
   * `false`: the removal is not an undo step, and the clip is also taken out
   * of every undo and redo state, so no undo or redo brings it back (a
   * clip element the page removed while its track was detached, #848).
   */
  undoable?: boolean;
}

/** Options of `addTrack`. */
export interface AddTrackOptions {
  /**
   * Where the track enters: its index in the new order (cut to a whole
   * number, then held between 0 and the number of tracks). Left out: at the end.
   */
  index?: number;
  /**
   * `true`: the add is one undo step (a user's edit: a dropped file, a "new
   * track" button). Left out: no step (#994): content the page or the app
   * puts in, written into every undo and redo state as well, so that no
   * undo, redo or abort takes it out. In an older state the track goes after
   * the nearest track before it that the state holds (first when none); an
   * older state that holds another track of its id loses that track first,
   * also a track the app renamed away from that id: an undo back past the
   * rename has neither the renamed track nor the old one; the new track
   * stays (maintainer's choice, #995). A clip id of the track is also taken
   * out of every other track in the older states (#1034), so do not reuse
   * the id of a removed clip: the undo history may still hold it.
   */
  undoable?: boolean;
}

/**
 * Options of the arrangement's `updateTrack` (named apart from dawcore's
 * `UpdateTrackOptions`, the options of `<daw-editor>`'s `updateTrack`).
 */
export interface ArrangementUpdateTrackOptions {
  /**
   * The ids of clips this update removes that the change should list in
   * `removedClips` (#1067): the tails a `carveTrackClipRange` dropped
   * (`dropped`), which never reach the track, so that whoever reports a
   * removed clip can. Each id is listed with this track's id and
   * `cause: 'requested'`. Before anything changes, a list that is not of
   * strings throws a `TypeError` and an id listed twice an `Error`, in every
   * form of the call; an id that a track still holds, the new track or any
   * other (#1119), throws an `Error`, also in a call that changes nothing.
   * An update that changes nothing lists nothing.
   */
  removedClips?: readonly ClipId[];
}

/** Options of `addClip`. */
export interface AddClipOptions {
  /**
   * `true`: the add is one undo step (a user's edit). Left out: no step
   * (#994): the clip is written into every undo and redo state that holds
   * its track, except one where it would overlap a clip of the track (an
   * undo of the edit that made room for it takes it out, a redo brings it
   * back). An older state that holds another clip of its id, in the track
   * or in another track, loses that clip first (#1034). So do not reuse the
   * id of a removed clip: an undo of its removal would no longer bring it
   * back.
   */
  undoable?: boolean;
}

/** How a mixer setter's change goes into the undo history. */
export interface MixerChangeOptions {
  /** Changes with the same id, one after another, are one undo step. */
  gesture?: string;
  /** Not an undo step: the value is written into every saved state as well. */
  undoable?: false;
}

/**
 * The kind of change a `subscribe` listener is told of:
 *
 * - `'set'`: `setTracks` replaced the whole set.
 * - `'add'`, `'remove'`, `'reorder'`: one track was added, removed or moved.
 * - `'update'`: one track changed (`updateTrack`, a clip added, removed,
 *   moved, trimmed or split).
 * - `'restore'`: an undo, a redo or an abort changed the tracks (and maybe
 *   the mix); `'restoreMix'`: it changed the mix only. One that also brings
 *   back other tempos or time signatures is a `'recompute'`.
 * - `'load'`: audio arrived and loading clips became loaded clips.
 * - `'mixer'`: one of the mixer setters changed a volume, mute, solo, pan
 *   or pan law.
 * - `'recording'`: a take was added or removed (`takes`), or it began to
 *   record or is stopping.
 * - `'recompute'`: `musicalTime` is another, and clips moved with their
 *   beats after a tempo change; or an engine gave clips their ticks. An undo,
 *   a redo or an abort of a tempo is this one change, with the tracks and
 *   the mix it brings back.
 * - `'history'`: only what can be undone or redone changed.
 */
export type ArrangementChangeType =
  | 'set'
  | 'add'
  | 'remove'
  | 'update'
  | 'reorder'
  | 'restore'
  | 'restoreMix'
  | 'load'
  | 'mixer'
  | 'recording'
  | 'recompute'
  | 'history';

/**
 * Why a clip is listed in `removedClips`: `'noAudioLeft'`, the arrangement
 * took it out by itself because nothing of its audio was left after its
 * offset (#859); `'requested'`, the caller of `updateTrack` listed it in the
 * `removedClips` option (#1067: a punch-in's dropped tail).
 */
export type ArrangementRemovedClipCause = 'noAudioLeft' | 'requested';

/** A clip a change took out of the current tracks and lists (#859, #1067). */
export interface ArrangementRemovedClip {
  readonly trackId: TrackId;
  readonly clipId: ClipId;
  readonly cause: ArrangementRemovedClipCause;
}

/** One undo step, as a user would name it (#1114). */
export interface ArrangementEdit {
  readonly kind: ArrangementEditKind;
  /**
   * Whether the edit was made now, taken back by an undo, or made again by a
   * redo. `kind`, `track` and `clip` name the edit itself in all three.
   */
  readonly step: 'made' | 'undone' | 'redone';
  /**
   * The track, or the clip's track, as the edit left it; one that was removed,
   * as it was. The first of `count`. Absent for `'several'` and `'tempoChange'`.
   */
  readonly track?: ArrangementTrack;
  /** The clip, likewise, for the kinds that name a clip. A split: the first
   *  half, under the name of the clip that was split. */
  readonly clip?: TrackClip | LoadingClip;
  /** For `'trackAdd'` and `'trackRemove'`: the ids of all `count` tracks, `track` first. */
  readonly trackIds?: readonly TrackId[];
  /** How many tracks or clips were edited; for `'several'`, how many things changed. */
  readonly count: number;
}

/** What a `subscribe` listener is told about a change. */
export interface ArrangementChangeInfo {
  readonly type: ArrangementChangeType;
  /**
   * The clips this change took out of the current tracks because nothing of
   * their audio was left after their `offset` (#859): a clip still loading
   * whose audio arrived (on a `'load'`), or one added when its audio was
   * loaded already (on that `'add'`, `'update'` or `'set'`). They are gone
   * from every state, not as an undo step. An `'update'` also lists the
   * clips its caller listed in `updateTrack`'s `removedClips` option (#1067:
   * a loading clip's tail that a take's carve dropped); those are part of
   * the update's undo step. Each entry's `cause` says which. Absent when
   * there are none; a clip the app removes without listing it there never is.
   */
  readonly removedClips?: readonly ArrangementRemovedClip[];
  /**
   * The ids this change took away: no track has them right after it. On a
   * `'remove'`, the track's; on an `'update'` that gave the track a new id,
   * the old one; on an undo, a redo or an abort, every track
   * the state it brought back does not hold. Absent when there are none, and
   * on every other type: also on a `'set'`, whatever `setTracks` left out,
   * since an app may empty the tracks and add them again (compare
   * `getTracks()` for those). A subscriber that is told late, because one
   * before it answered with another change, still gets this change's own ids:
   * `getTracks()` says whether a track of such an id is back.
   */
  readonly removedTrackIds?: readonly TrackId[];
  /**
   * The undo step this change made, took back or made again. Absent for a
   * change that is no step (`undoable: false`, `setTracks`, audio that
   * arrived, a tempo change), for a change inside an open transaction (its
   * commit has the edit), for an abort and for a step between two states with
   * the same content. Each change of a mixer gesture has
   * one of its own.
   */
  readonly edit?: ArrangementEdit;
}

/**
 * The owner of the tracks, of the mix and of the undo history. Everything
 * else reads it (`getTracks`, `getMixer`, `subscribe`) and changes it by
 * calling its methods. An `EditorEngine` built on it plays it.
 *
 * Nothing it returns is a copy: never write to a tracks array, a track, a
 * clip or the mixer Map. Outside production builds the tracks are frozen.
 */
export interface Arrangement {
  // read
  /**
   * The tracks and their clips: loaded clips (`TrackClip`) and clips whose
   * audio is not loaded yet (`LoadingClip`; tell them apart with
   * `isLoadingClip`). The same array until they change.
   */
  getTracks(): readonly ArrangementTrack[];
  /**
   * The current volume, mute, solo and pan by track id (the stored mute: the
   * mute of the track a take is recording onto is not forced here). The same
   * Map until a value changes, a track with a new id enters, entries of
   * tracks that are gone are dropped, or an undo, a redo or an abort brings
   * back another state's Map. `mixerVersion` counts the value changes of
   * current tracks, and also the start or end of a take's mute on a current
   * track, which leaves this Map as it is; an entry seeded, carried or
   * dropped with its track is not counted. A track's own mixer fields in
   * `getTracks()` are the values it entered with; the current ones are here.
   */
  getMixer(): ReadonlyMap<TrackId, TrackMixerValues>;
  /**
   * Be told after every change (tracks, mix or history), once per change, in
   * the order the changes were made, with the kind of change it was and the
   * clips it took out (`removedClips`). Read what changed from the
   * arrangement itself. Returns a function that stops
   * it. A listener that throws is reported with `console.warn` and does not
   * fail the change.
   */
  subscribe(listener: (change: ArrangementChangeInfo) => void): () => void;
  /** Counts changes to the tracks. */
  readonly tracksVersion: number;
  /** Counts changes to the mix. */
  readonly mixerVersion: number;

  // whole set
  /**
   * Replace every track. Clears the undo history and ends an open
   * transaction. An id that is in the tracks being replaced keeps its mix.
   */
  setTracks(tracks: readonly NewTrack[]): void;

  // tracks
  /**
   * Add a track. Not an undo step unless `{ undoable: true }` (see
   * `AddTrackOptions`). Throws for an `index` that is not a finite number.
   */
  addTrack(track: NewTrack, options?: AddTrackOptions): void;
  /**
   * Add a clip at the end of a track's clips. Not an undo step unless
   * `{ undoable: true }` (see `AddClipOptions`). Changes nothing for an id no
   * track has; throws, changing nothing, for a clip of the other kind, a
   * clip id any track holds, or a clip that overlaps one of the track's.
   */
  addClip(
    trackId: TrackId,
    clip: TrackClip | LoadingClip | NewMidiClip,
    options?: AddClipOptions
  ): void;
  /**
   * Remove a track: an undo step (see `RemoveTrackOptions`). Changes nothing
   * for an id no track has; throws, changing nothing, while a take is on the
   * track (`takeTrackIds`), as `setTracks` without it and `updateTrack` with
   * another id do.
   */
  removeTrack(trackId: TrackId, options?: RemoveTrackOptions): void;
  /**
   * Remove a clip, from whichever track holds it: an undo step; nothing
   * changes when no current track holds it. With `undoable: false` there is
   * no step, and the clip is also taken out of every undo and redo state, on
   * whichever track a state holds it (a clip moved to another track).
   */
  removeClip(clipId: ClipId, options?: RemoveClipOptions): void;
  /**
   * Replace a track, with a track or with a function of the current one.
   * Changes nothing for an id no track has (a track object is still checked
   * and may throw; a function is not called; `options.removedClips` is still
   * checked and may throw). The mixer fields of the new
   * track are not read: use the setters. A track that is given a new id
   * takes its mix with it. `options.removedClips`: clips the update removed
   * that the change lists in `removedClips` (see `ArrangementUpdateTrackOptions`).
   */
  updateTrack(
    trackId: TrackId,
    next: NewTrack | ((track: ArrangementTrack) => NewTrack),
    options?: ArrangementUpdateTrackOptions
  ): void;
  /**
   * Move a track to another place in the order. `toIndex` is an integer: one
   * outside the order is the first or the last place, and anything else
   * (`NaN`, an infinity, a fraction, a non-number) throws a `TypeError`
   * before anything changes.
   */
  reorderTrack(trackId: TrackId, toIndex: number): void;

  // clips, found by id on whichever track holds them (a clip id is unique
  // across the tracks; an id no track holds is warned about and changes
  // nothing). A clip that is still loading cannot be edited: these treat it
  // as a clip that is not there; a move or a trim of a loaded clip collides
  // with it, at its span or at its start: trackClipSpans, #859
  /** Move a clip by `delta` seconds. Returns the delta actually applied (0 when it cannot move). */
  moveClip(clipId: ClipId, delta: number): number;
  /** Move one edge of a clip by `delta` seconds. */
  trimClip(clipId: ClipId, boundary: 'left' | 'right', delta: number): void;
  /**
   * Split a clip at `at`, a time on the timeline in seconds. The left half
   * keeps the clip's id, the right half gets a generated one; throws,
   * changing nothing, should a clip already have that id (#1034).
   */
  splitClip(clipId: ClipId, at: number): void;
  /** A loaded clip's bounds; null for an id no track holds, or a clip still loading. */
  getClipBounds(clipId: ClipId): ClipBounds | null;
  /** How far a trim of that edge can go (0 for an id no track holds, or a clip still loading). */
  constrainTrimDelta(clipId: ClipId, boundary: 'left' | 'right', delta: number): number;

  // mixer (each call is an undo step, or a part of an open transaction; see
  // `MixerChangeOptions` for one step made of many calls, and for a value
  // that is no step. An undo, a redo or an abort brings back the mix of the
  // state it returns to. A value that does not change, or a track that is
  // not in the current tracks, changes nothing)
  /** Finite and 0 or more (above 1 boosts). A non-number or a non-finite value throws a TypeError, a negative one a RangeError, before anything changes. */
  setTrackVolume(trackId: TrackId, volume: number, options?: MixerChangeOptions): void;
  setTrackMute(trackId: TrackId, muted: boolean, options?: MixerChangeOptions): void;
  setTrackSolo(trackId: TrackId, soloed: boolean, options?: MixerChangeOptions): void;
  /** Finite, from -1 to 1. A non-number or a non-finite value throws a TypeError, one outside the range a RangeError, before anything changes. */
  setTrackPan(trackId: TrackId, pan: number, options?: MixerChangeOptions): void;
  /**
   * Set a track's pan law (#684): `'mono'` or `'stereo'`. Any other value,
   * `'auto'` included, throws a `TypeError`. A mixer value like the four
   * above: `'auto'` until the track's first decoded audio decides it, after
   * which the track's clips do not change it. A MIDI track has none to set.
   */
  setTrackPanLaw(trackId: TrackId, panLaw: DecidedPanLaw, options?: MixerChangeOptions): void;

  // the running takes
  /**
   * The takes that are being started or recorded. One that is
   * `'stopping'` is not in it any more. While there is one, the editors do
   * not move the playhead, and an engine's loop does not wrap (its setting
   * stays). The same array until one starts or ends; never write to it. A
   * change of a take's phase is announced to `subscribe` as `'recording'`.
   */
  readonly takes: readonly RecordingTake[];
  /**
   * Add a take that is starting or running. The capture that records it calls
   * this (`useIntegratedRecording` and `<daw-editor>` do), so that what pauses
   * or stops playback ends the take, and the end of the last take stops the
   * playback that runs with it. Throws while the arrangement plays: a take
   * starts at rest, and an overdub is played after it. Returns the function
   * that removes it: call it once the take is saved, or its start failed. Not
   * an undo step, and undo, redo, an abort, `setTracks` and `clearHistory`
   * change no take. A playout adapter that throws on the take's mute is
   * reported by its engine (`adaptererror`), not thrown here. Adding a take
   * twice throws.
   */
  addTake(take: RecordingTake): () => void;
  /**
   * The ids of the tracks a take is on: starting, recording or being saved,
   * until the take is removed, which is once its clip is on the track. Such a
   * track cannot be removed, nor given another id: the call throws. An Undo, a
   * Redo or an abort may take it out: the take goes on, and is saved if the
   * track is back when it ends. A remove button reads it, to be unavailable. A
   * change is announced to `subscribe` as `'recording'`. The same Set until one
   * is added or removed; never write to it.
   */
  readonly takeTrackIds: ReadonlySet<TrackId>;
  /**
   * The ids of the tracks a take is recording onto: those of the added takes
   * that have begun to capture, until they are removed. Such a track plays
   * muted: the engine's `getState().tracks` and its adapter have it muted,
   * while its mute in `getMixer()` stays as it is and comes back when the take
   * is over. An id that is not in the current tracks mutes nothing until a
   * track of that id enters. The same Set until one is added or removed;
   * never write to it.
   */
  readonly recordingTrackIds: ReadonlySet<TrackId>;

  // history
  /**
   * How many undo steps the arrangement keeps: the `undoLimit` it was made
   * with (`createArrangement({ undoLimit })`), 100 without one. It does not
   * change; when the limit is reached the oldest step is dropped.
   */
  readonly undoLimit: number;
  /**
   * Whether `undo()` does something now. A step that brings back another tempo is
   * made only at rest: false while the song plays or records, and true again after.
   */
  readonly canUndo: boolean;
  /** Whether `redo()` does something now; see `canUndo`. */
  readonly canRedo: boolean;
  /** With a transaction open: aborts it first. */
  undo(): void;
  /** With a transaction open: aborts it first. */
  redo(): void;
  clearHistory(): void;
  /**
   * Changes made until `commitTransaction` are one undo step, and the tempos set in
   * it (`setMusicalTime(time, { undoable: true })`) one of their own before it: an
   * undo takes back the tracks first, which it can while they play, and another the tempos.
   */
  beginTransaction(): void;
  /**
   * Whether a transaction is open (between `beginTransaction` and its commit
   * or abort). Code that groups its own changes into one step joins an open
   * transaction instead of opening one, which would replace it (#995).
   */
  readonly inTransaction: boolean;
  commitTransaction(): void;
  /** Put the tracks and the mix back as they were when the transaction began. */
  abortTransaction(): void;

  // loading
  /**
   * Where each source the clips name is: pending, loaded or failed (also a
   * source of which a clip in the current tracks could not be made from its
   * audio). Read it with `getSnapshot()` or
   * `subscribe()`; the same object until a status changes. When a source is
   * loaded, every loading clip that names it has become a loaded clip, in the
   * current tracks and in every undo and redo state; that is not an undo step.
   * The tracks change first and are announced first: a `subscribe` listener
   * told of the loaded clip still reads the source as pending here.
   */
  readonly sources: ValueSource<ArrangementSourcesValue>;
  /**
   * Whether a press of Play would play: false until the arrangement's first
   * ready, true from then on (`sources`' `canPlay`, announced there). Both
   * editors read it: React's `useIsPlaying().canPlay`, `<daw-editor>`'s
   * `canPlay` and `daw-ready`, and a recording does not start before it.
   */
  readonly canPlay: boolean;
  /**
   * Every tempo and time signature. The arrangement owns them: an engine and
   * both editors read them here, and their own setters (`engine.setTempo()`,
   * the editor's `bpm`) ask the arrangement. The same object until it changes;
   * never written to. A list is empty while none was set, which is 120 bpm or
   * 4/4 (core's `tempoOf` converts with it).
   *
   * The ticks are counted in its `ppqn`: that of the engine that plays the
   * arrangement, or of the last one that did, as the `startTick` of its clips is.
   * Before the first engine it is the one the lists were given in, and `undefined`
   * when they named none: their ticks are then taken as that engine's. A clip's
   * `startTick` names no ppqn, so before the first engine it is always that engine's.
   */
  readonly musicalTime: MusicalTime;
  /**
   * Replace every tempo and time signature. To change one of the two lists,
   * pass the other as it is: `setMusicalTime({ ...arrangement.musicalTime, meters })`.
   * An empty list is 120 bpm or 4/4. Not an undo step, unless `undoable` says so.
   *
   * `ppqn` says what the ticks of both lists are counted in, a MIDI file's for
   * example; the engine reads them in its own. Left out, they are the engine's.
   *
   * The tempos change only at rest (for now: #1384). While something plays, a
   * play waits to start or a take is not saved yet, other tempos throw an
   * `Error`: pause or stop first. The tempos there are, and other time
   * signatures, are accepted.
   *
   * With an engine on the arrangement, its clips placed by ticks, its loop, its selection, the
   * cursor and the place Stop returns to move with their beats at once, so a
   * play that was paused goes on from its beat. Without one they move when the
   * next engine is there. Announced as `'recompute'` when something is played
   * differently.
   *
   * Also throws, and changes nothing: a list that cannot be played (`RangeError`;
   * a list starts at tick 0 and its ticks increase, a time signature begins on
   * a bar line, at the engine's ppqn too), a `ppqn` that is not a whole number
   * from 1 (`RangeError`), a tempo that would move a clip or the loop to 2^22 s or
   * past it (`RangeError`), a call made from inside the `setMusicalTime()` of an
   * adapter, and whatever that method throws. When the adapter throws later, on a
   * track or a loop it is sent at its new time, the change stands, as with any
   * other edit.
   */
  setMusicalTime(time: MusicalTime, options?: SetMusicalTimeOptions): void;
  /**
   * Keep the first ready back until the returned function is called: for
   * tracks that are on their way (a project being fetched, files being
   * decoded). Holds add up; calling the function again does nothing. After
   * the first ready it does nothing (#1203).
   */
  holdFirstReady(): () => void;
  /**
   * Start a source whose load failed again. Does nothing for any other
   * source, also one shown as failed because a clip could not be made from
   * its audio (the audio is loaded; loading it again changes nothing).
   */
  retry(src: ClipSource): void;
}

export interface CreateArrangementOptions {
  /** The first tracks. Not an undo step. */
  tracks?: readonly NewTrack[];
  /** The first tempos and time signatures, as `setMusicalTime()` takes them. Default: none set. */
  musicalTime?: MusicalTime;
  /** Maximum number of undo steps (default 100). */
  undoLimit?: number;
  /**
   * How a clip's source becomes an AudioBuffer. Default: `defaultLoadSource`
   * (fetch a URL or read a Blob, then decode).
   */
  loadSource?: LoadSource;
  /**
   * The total time one load of a source may take, in milliseconds, from the
   * call of `loadSource` to its result (the wait for an audio context to
   * decode with is not counted). A load that takes longer fails its source
   * with a `TimeoutError`; `retry(src)` starts it again. The arrangement
   * enforces it around any `loadSource`, also one that ignores its signal.
   * Default: no limit (`Infinity`). A number that is not above 0 throws.
   */
  sourceTimeout?: number;
  /**
   * How long a load may go without receiving data, in milliseconds: no
   * response yet, or no new bytes. Default: 30000. `Infinity`: no limit. A
   * number that is not above 0 throws. `defaultLoadSource` applies it to a
   * fetch, so a download that keeps arriving is never cut off; a `loadSource`
   * of your own receives it as `stallTimeout` and is not timed by it.
   */
  sourceStallTimeout?: number;
}
