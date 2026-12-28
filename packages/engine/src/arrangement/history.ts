/**
 * Undo and redo as pure functions over references to earlier states.
 *
 * A state is the tracks array and the mixer Map from one moment (#843).
 * Nothing here copies a track or an entry: the arrangement never writes into
 * an array or a Map it has replaced, so a reference is a snapshot.
 */

import type { ArrangementTrack, ClipId, TrackId } from '@waveform-playlist/core';
import { decidePanLaws, sameMixerValues, seedMixer, setMixerValues, withoutEntry } from './mixer';
import type { Mixer, TrackMixerValues } from './mixer';
import { countedIn, type KeptTime } from '../musicalTime';

export type Tracks = readonly ArrangementTrack[];

/** The tempos and time signatures an undo step has set: those before it, and its own. */
export interface TimeChange {
  readonly from: KeptTime;
  readonly to: KeptTime;
}

/** The tracks and the mix from one moment: an undo or redo step, a transaction's base. */
export interface SavedState {
  readonly tracks: Tracks;
  readonly mixer: Mixer;
  /**
   * On an undo or redo step: the track that the edit between it and the state
   * next to it moved. When two neighbours changed places, only this says which
   * of them was moved.
   */
  readonly moved?: TrackId;
  /**
   * How many times a tempo had moved clips when the state was saved. On an
   * undo or redo step it is that of the edit, as `moved` is: another count
   * than the current one says that the edit was made at another tempo.
   */
  readonly tempoMoves?: number;
  /**
   * On an undo or redo step: the tempos the edit set, when it set any. The
   * clips of every saved state are at the tempo of now, so this alone says it.
   */
  readonly time?: TimeChange;
}

export interface History {
  /** Earlier states, oldest first. */
  readonly undo: readonly SavedState[];
  /** States that were undone, the next one to redo last. */
  readonly redo: readonly SavedState[];
}

export const EMPTY_HISTORY: History = { undo: [], redo: [] };

/** The state a transaction began from, and whether anything has changed since. */
export interface TransactionBase {
  readonly state: SavedState;
  readonly changed: boolean;
  /** The track the newest reorder inside it moved. */
  readonly moved?: TrackId;
  /**
   * The tracks the purges made while it was open took a clip from: the
   * commit does not count a law on one of them that holds no clips
   * (`sameStateByContent`), as the purge itself does not.
   */
  readonly lawFree?: ReadonlySet<string>;
  /** The tempos that were set inside it as a part of its step. */
  readonly time?: TimeChange;
}

/** The base with these tracks added to its `lawFree`; the same object when it has them all. */
export function withLawFree(base: TransactionBase, lawFree: ReadonlySet<string>): TransactionBase {
  const held = base.lawFree;
  if ([...lawFree].every((id) => held?.has(id))) return base;
  return { ...base, lawFree: new Set([...(held ?? []), ...lawFree]) };
}

/** Record `state` as the state to return to. Clears redo; keeps at most `limit` steps. */
export function pushStep(history: History, state: SavedState, limit: number): History {
  const undo = [...history.undo, state];
  return { undo: undo.length > limit ? undo.slice(undo.length - limit) : undo, redo: [] };
}

/** `state` as the step on the other side of the edit that `step` was saved for. */
const asStep = (state: SavedState, { moved, tempoMoves, time }: SavedState): SavedState => {
  if (moved === undefined && time === undefined && tempoMoves === state.tempoMoves) return state;
  return {
    ...state,
    tempoMoves,
    ...(moved === undefined ? {} : { moved }),
    ...(time === undefined ? {} : { time }),
  };
};

/** Step back. `current` becomes the state to redo. Null when there is nothing to undo. */
export function undoStep(
  history: History,
  current: SavedState
): { history: History; state: SavedState } | null {
  if (history.undo.length === 0) return null;
  const state = history.undo[history.undo.length - 1];
  return {
    history: {
      undo: history.undo.slice(0, -1),
      redo: [...history.redo, asStep(current, state)],
    },
    state,
  };
}

/** Step forward again. `current` becomes the state to undo to. Null when there is nothing to redo. */
export function redoStep(
  history: History,
  current: SavedState
): { history: History; state: SavedState } | null {
  if (history.redo.length === 0) return null;
  const state = history.redo[history.redo.length - 1];
  return {
    history: {
      undo: [...history.undo, asStep(current, state)],
      redo: history.redo.slice(0, -1),
    },
    state,
  };
}

/** The base of a new transaction. */
export function beginBase(state: SavedState): TransactionBase {
  return { state, changed: false };
}

/** The state with other tracks and the same mix; the same object when the tracks are the same array. */
export function withStateTracks(state: SavedState, tracks: Tracks): SavedState {
  return tracks === state.tracks ? state : { ...state, tracks };
}

/** The tempos of an edit, those that were given before any engine counted in the first one's ppqn. */
export function withTimeIn<T extends { readonly time?: TimeChange }>(edit: T, ppqn: number): T {
  if (!edit.time) return edit;
  const { from, to } = edit.time;
  return { ...edit, time: { from: countedIn(from, ppqn), to: countedIn(to, ppqn) } };
}

/** The steps without the tempos `isGone` picks; the same `history` when it picks none. */
export function withoutTimes(history: History, isGone: (time: TimeChange) => boolean): History {
  const picks = ({ time }: SavedState) => time !== undefined && isGone(time);
  if (![...history.undo, ...history.redo].some(picks)) return history;
  return mapHistoryStates(history, (state) =>
    picks(state) ? { ...state, time: undefined } : state
  );
}

/** Without the steps that set nothing but tempos that `isUnheard` says play the same. */
export function withoutUnheard(
  { undo, redo }: History,
  current: SavedState,
  isUnheard: (time: TimeChange) => boolean
): History {
  // Both lists end with the step next to the current state.
  const kept = (steps: readonly SavedState[]) =>
    steps.filter(
      (step, i) =>
        !step.time ||
        !isUnheard(step.time) ||
        !sameStateByContent(step, steps[i + 1] ?? current, new Set())
    );
  return { undo: kept(undo), redo: kept(redo) };
}

export const withTimesIn = (history: History, ppqn: number): History =>
  mapHistoryStates(history, (state) => withTimeIn(state, ppqn));

/** Every step with its tracks passed through `map` (the mixes are kept). */
export function mapHistoryTracks(history: History, map: (tracks: Tracks) => Tracks): History {
  const each = (state: SavedState) => withStateTracks(state, map(state.tracks));
  return { undo: history.undo.map(each), redo: history.redo.map(each) };
}

/** `tracks` without the track of that id; the same array when it holds no such track. */
export function withoutTrack(tracks: Tracks, trackId: TrackId): Tracks {
  return tracks.some((track) => track.id === trackId)
    ? tracks.filter((track) => track.id !== trackId)
    : tracks;
}

/**
 * A function that takes a track out of a state: out of its tracks, and its
 * entry out of its mix. A state that never held the track is the same
 * object; states that shared a Map go on sharing one.
 */
export function stateWithoutTrack(trackId: TrackId): (state: SavedState) => SavedState {
  const mixers = new Map<Mixer, Mixer>();
  const mixerWithout = (mixer: Mixer): Mixer => {
    const known = mixers.get(mixer);
    if (known) return known;
    const next = withoutEntry(mixer, trackId);
    mixers.set(mixer, next);
    return next;
  };
  return (state) => {
    const tracks = withoutTrack(state.tracks, trackId);
    const mixer = mixerWithout(state.mixer);
    return tracks === state.tracks && mixer === state.mixer ? state : { ...state, tracks, mixer };
  };
}

function sameMixerAsideFromLaws(
  a: SavedState,
  b: SavedState,
  lawFree: ReadonlySet<string>
): boolean {
  if (lawFree.size === 0) return sameMixerValues(a.mixer, b.mixer);
  // "Holds no clips", which is stricter than "holds no audio": a loading
  // clip counts, and so does a MIDI clip. A MIDI track's law pans nothing
  // (its pan stage is always mono), but a MIDI track can carry a decided law
  // (an audio track turned into a MIDI one keeps it): a step that differs by
  // it on a track with clips stays.
  const holdsNoClips = (id: string) => a.tracks.find((t) => t.id === id)?.clips.length === 0;
  return sameMixerValues(a.mixer, b.mixer, (id) => lawFree.has(id) && holdsNoClips(id));
}

/**
 * The same tracks by content (the same tracks in the same order, each with the
 * same fields, and clips with the same fields in the same order; the order of
 * a record's keys does not count) and the same mix, except the pan law
 * of a track named in `lawFree` that holds no clips (maintainer, 2026-12-14:
 * a law with no audio to pan changes nothing a listener hears, and the purge
 * of a clip leaves its law behind). Nested values (fades, MIDI notes, peaks)
 * are compared by object, so two states it calls the same are the same.
 * Used at a transaction's commit and between neighbouring steps
 * (`dropRepeats`), so edits that cancel out leave no undo step even when a
 * track or clip was recreated as an equal object (#1242).
 */
export function sameStateByContent(
  a: SavedState,
  b: SavedState,
  lawFree: ReadonlySet<string>
): boolean {
  if (a === b) return true;
  if (!sameTracksByContent(a.tracks, b.tracks)) return false;
  return sameMixerAsideFromLaws(a, b, lawFree);
}

/**
 * Drop every step that no longer differs from the state next to it (towards
 * `current`): undoing or redoing it would do nothing visible. Steps are
 * compared by content (`sameStateByContent`), since a purge or a write can
 * leave two equal steps holding a track or a clip in different objects
 * (#1242). The same `history` object when no step goes. A difference in the
 * pan law of a track named in `lawFree` that holds no clips in either state
 * does not count: the purge passes the tracks it took the clip from. A step that
 * set the tempos is never dropped.
 */
export function dropRepeats(
  history: History,
  current: SavedState,
  lawFree: ReadonlySet<string> = new Set()
): History {
  const sameState = (a: SavedState, b: SavedState) => sameStateByContent(a, b, lawFree);
  // Oldest first, towards the current state: keep a step only where it differs from the one after it.
  const undo: SavedState[] = [];
  for (const step of history.undo) {
    const last = undo[undo.length - 1];
    if (!last || last.time || !sameState(last, step)) undo.push(step);
    // The edit of `last` changed nothing, and the one of `step` is next: its tempos go along.
    else if (step.time) undo[undo.length - 1] = step;
  }
  for (let last = undo[undo.length - 1]; last && !last.time; last = undo[undo.length - 1]) {
    if (!sameState(last, current)) break;
    undo.pop();
  }

  // The redo stack is stored with the next state to redo LAST: walk it away from the current state.
  const redoFromCurrent: SavedState[] = [];
  for (let i = history.redo.length - 1; i >= 0; i--) {
    const step = history.redo[i];
    const before =
      redoFromCurrent.length > 0 ? redoFromCurrent[redoFromCurrent.length - 1] : current;
    if (step.time || !sameState(before, step)) redoFromCurrent.push(step);
  }

  if (undo.length === history.undo.length && redoFromCurrent.length === history.redo.length) {
    return history;
  }
  return { undo, redo: redoFromCurrent.reverse() };
}

/** The same steps, as the same objects. */
function sameSteps(a: History, b: History): boolean {
  return (
    a === b ||
    (a.undo.length === b.undo.length &&
      a.redo.length === b.redo.length &&
      a.undo.every((step, i) => step === b.undo[i]) &&
      a.redo.every((step, i) => step === b.redo[i]))
  );
}

/** Every undo and redo state passed through `map`. */
export function mapHistoryStates(
  history: History,
  map: (state: SavedState) => SavedState
): History {
  return { undo: history.undo.map(map), redo: history.redo.map(map) };
}

/**
 * Take a track out of every state: the current state, each undo and redo
 * step (its tracks and its mixer entry) and an open transaction's base, so
 * that no undo, redo or abort brings it back. A step that no longer differs
 * from the state next to it would do nothing, and is dropped: next to the
 * newest step is the base while a transaction is open (the state an abort
 * returns to, and the step a commit pushes), else the current state. A state
 * that never held the track is the same object as before; the same `history`
 * object comes back when no step changed.
 */
export function purgeTrack(
  history: History,
  current: SavedState,
  trackId: TrackId,
  base: SavedState | null = null
): { history: History; current: SavedState; base: SavedState | null } {
  return purgeStates(history, current, stateWithoutTrack(trackId), base);
}

/**
 * A clip out of every track of every state, by its id: what
 * `removeClip(…, { undoable: false })` does. A clip id is unique in a state,
 * and a state that holds the id on another track holds the same clip, moved
 * (#1233: stripping one track left the clip in the states saved before or
 * after a move, and an undo or redo brought it back).
 */
export function purgeClip(
  history: History,
  current: SavedState,
  clipId: ClipId,
  base: SavedState | null = null
): {
  history: History;
  current: SavedState;
  base: SavedState | null;
  /** The tracks that held the clip in some state. */
  lawFree: ReadonlySet<string>;
} {
  const isGone = (c: { id: string }) => c.id === clipId;
  const states = [...history.undo, ...history.redo, current, ...(base ? [base] : [])];
  const trackIds = new Set(
    states.flatMap((state) => state.tracks.filter((t) => t.clips.some(isGone)).map((t) => t.id))
  );
  let result = { history, current, base };
  for (const trackId of trackIds) {
    const strip = stateWithoutClip(result.history, result.current, trackId, isGone, result.base);
    result = purgeStates(result.history, result.current, strip, result.base, trackIds);
  }
  return { ...result, lawFree: trackIds };
}

/**
 * These clip OBJECTS of a track out of every state (#859: a loading clip with
 * nothing of its audio left, removed when the audio arrives). By object, not
 * by id: another state can hold a clip of that id that is usable.
 */
export function purgeClipObjects(
  history: History,
  current: SavedState,
  trackId: TrackId,
  clips: ReadonlySet<object>,
  base: SavedState | null = null
): {
  history: History;
  current: SavedState;
  base: SavedState | null;
  /** What the purge made of each state, for one the caller holds (a gesture's). */
  strip: (state: SavedState) => SavedState;
  /** The track it took the clips from. */
  lawFree: ReadonlySet<string>;
} {
  const strip = stateWithoutClip(history, current, trackId, (c) => clips.has(c), base);
  const lawFree = new Set([trackId]);
  return { ...purgeStates(history, current, strip, base, lawFree), strip, lawFree };
}

type SavedTrack = SavedState['tracks'][number];

/**
 * A function that takes a track's clip out of a state. The states are
 * walked in time order (undo steps oldest first, an open transaction's base,
 * the current state, the redo steps nearest first): a track that, after the
 * clip is gone, equals the same track in the state just before becomes that
 * object, so the states go on sharing objects and `dropRepeats` drops exactly the
 * steps that now change nothing, on either side of the current state
 * (review of #919: matching the oldest equal object left a no-op step when
 * the track had held the same content at two times). A state that holds
 * neither the clip nor a track equal to the one before is the same object.
 */
export function stateWithoutClip(
  history: History,
  current: SavedState,
  trackId: TrackId,
  isGone: (clip: SavedTrack['clips'][number]) => boolean,
  base: SavedState | null = null
): (state: SavedState) => SavedState {
  const inOrder = [
    ...history.undo,
    ...(base ? [base] : []),
    current,
    ...[...history.redo].reverse(),
  ];
  const mapped = new Map<SavedState, SavedState>();
  let before: SavedTrack | undefined;
  let stripped = false;
  for (const state of inOrder) {
    const known = mapped.get(state);
    if (known) {
      before = known.tracks.find((t) => t.id === trackId);
      continue;
    }
    const track = state.tracks.find((t) => t.id === trackId);
    let next: SavedTrack | undefined = track;
    if (track?.clips.some(isGone)) {
      next = { ...track, clips: track.clips.filter((c) => !isGone(c)) };
      stripped = true;
    }
    // Once a state was stripped, an equal track next to it is the same object.
    if (stripped && next && before && next !== before && sameTrackFields(before, next))
      next = before;
    mapped.set(
      state,
      next === track
        ? state
        : { ...state, tracks: state.tracks.map((t) => (t === track ? next! : t)) }
    );
    before = next;
  }
  return (state) => mapped.get(state) ?? state;
}

/**
 * Every saved track that has the same fields as the current state's track of
 * that id, and clips with the same fields in the same order, becomes that
 * object (#962, round 7; #1242): two walks over different states (the history
 * and a gesture's saved history) can make equal tracks of different objects,
 * and so can an edit that is undone by hand (a clip moved out and back).
 * `dropRepeats` and the gesture's checks compare by content, so this only
 * lets the states share objects. Content is not changed; a state with nothing
 * to replace is the same object.
 */
export function withCurrentTracks(history: History, current: SavedState): History {
  const byId = new Map(current.tracks.map((t) => [t.id, t] as const));
  const canon = (state: SavedState): SavedState => {
    let changed = false;
    const tracks = state.tracks.map((t) => {
      const now = byId.get(t.id);
      if (now && now !== t && sameTrackContent(t, now)) {
        changed = true;
        return now;
      }
      return t;
    });
    return changed ? { ...state, tracks } : state;
  };
  return mapHistoryStates(history, canon);
}

/** The same fields as the same values, `skip` left out. */
export function sameRecordFields<T extends object>(a: T, b: T, skip?: keyof T): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof T>;
  for (const key of keys) {
    if (key !== skip && a[key] !== b[key]) return false;
  }
  return true;
}

/** The same fields as the same values, and the same clip objects in the same order. */
function sameTrackFields(a: SavedTrack, b: SavedTrack): boolean {
  return (
    sameRecordFields(a, b, 'clips') &&
    a.clips.length === b.clips.length &&
    a.clips.every((c, i) => c === b.clips[i])
  );
}

/** The same fields as the same values, and clips with the same fields in the same order. */
export function sameTrackContent(a: SavedTrack, b: SavedTrack): boolean {
  return (
    a === b ||
    (sameRecordFields(a, b, 'clips') &&
      a.clips.length === b.clips.length &&
      a.clips.every((c, i) => c === b.clips[i] || sameRecordFields(c, b.clips[i])))
  );
}

function sameTracksByContent(a: Tracks, b: Tracks): boolean {
  return a === b || (a.length === b.length && a.every((track, i) => sameTrackContent(track, b[i])));
}

/**
 * Apply `strip` to the current state, an open transaction's base and every
 * undo and redo state, then drop the steps that no longer differ, also a
 * step that differs only by which object holds an equal track, or only by
 * the pan law of a track in `lawFree` (the tracks the purge takes from)
 * that holds no clips.
 */
function purgeStates(
  history: History,
  current: SavedState,
  strip: (state: SavedState) => SavedState,
  base: SavedState | null,
  lawFree: ReadonlySet<string> = new Set()
): { history: History; current: SavedState; base: SavedState | null } {
  const nextCurrent = strip(current);
  const nextBase = base && strip(base);
  const next = nextBase ?? nextCurrent;
  const mapped = mapHistoryStates(history, strip);
  // A saved track can equal the track of the state next to the steps in
  // another object (an earlier purge made each from its own state, with a
  // state that differed between them, inside a transaction that was then
  // aborted): compare by content, as a gesture that returns does. Only when
  // that drops a step; otherwise every state stays the object it was.
  const byContent = dropRepeats(withCurrentTracks(mapped, next), next, lawFree);
  const dropped =
    byContent.undo.length < mapped.undo.length || byContent.redo.length < mapped.redo.length;
  const stripped = dropped ? byContent : mapped;
  return {
    history: sameSteps(stripped, history) ? history : stripped,
    current: nextCurrent,
    base: nextBase,
  };
}

/**
 * A function that writes mixer values into the entry of `trackId` of a state
 * (a value that is not an undo step, so that no undo, redo or abort brings
 * the old one back). A state that has no entry for the track, or has these
 * values, is the same object; states that shared a Map go on sharing one;
 * nothing is written into a Map that exists.
 */
export function stateWithMixerValues(
  trackId: TrackId,
  patch: Partial<TrackMixerValues>
): (state: SavedState) => SavedState {
  const mixers = new Map<Mixer, Mixer>();
  // Per state too, so that a state written twice is one object.
  const states = new Map<SavedState, SavedState>();
  return (state) => {
    const known = states.get(state);
    if (known) return known;
    let mixer = mixers.get(state.mixer);
    if (!mixer) {
      mixer = setMixerValues(state.mixer, trackId, patch);
      mixers.set(state.mixer, mixer);
    }
    const next = mixer === state.mixer ? state : { ...state, mixer };
    states.set(state, next);
    return next;
  };
}

/**
 * A function that gives a state the pan laws its own tracks decide
 * (`decidePanLaws`, #684): a track whose entry is `'auto'` and that holds
 * decoded audio gets the law of that audio. A state in which nothing is
 * decided is the same object; states that shared both their tracks and
 * their Map go on sharing a Map.
 */
export function stateWithDecidedPanLaws(): (state: SavedState) => SavedState {
  const decided = new Map<Mixer, Map<Tracks, Mixer>>();
  const states = new Map<SavedState, SavedState>();
  return (state) => {
    const known = states.get(state);
    if (known) return known;
    let byTracks = decided.get(state.mixer);
    if (!byTracks) {
      byTracks = new Map();
      decided.set(state.mixer, byTracks);
    }
    let mixer = byTracks.get(state.tracks);
    if (!mixer) {
      mixer = decidePanLaws(state.mixer, state.tracks);
      byTracks.set(state.tracks, mixer);
    }
    const next = mixer === state.mixer ? state : { ...state, mixer };
    states.set(state, next);
    return next;
  };
}

/**
 * A function that puts a track that is not an undo step into a saved state
 * (#994: what the page or the app adds). The track goes after the nearest
 * track of `before` (the ids before it in the current order, nearest last)
 * that the state holds, first when it holds none (D6), and its mixer entry is
 * seeded from its own fields. The one `track` object goes into every state.
 * The caller takes an older track of that id out first (D4). States that
 * shared a tracks array, or a Map, go on sharing one; `current` gives the
 * arrays and the Map the current state had before and has after the add, so
 * that a saved state that shared them shares the new ones (the history's
 * walks map each object once, and a walk tells a changed state by its object, review
 * of #995).
 */
export function stateWithTrack(
  track: SavedTrack,
  before: readonly string[],
  current?: { tracks: readonly [Tracks, Tracks]; mixer: readonly [Mixer, Mixer] }
): (state: SavedState) => SavedState {
  const arrays = new Map<Tracks, Tracks>(current ? [current.tracks] : []);
  const mixers = new Map<Mixer, Mixer>(current ? [current.mixer] : []);
  const states = new Map<SavedState, SavedState>();
  const withTrack = (tracks: Tracks): Tracks => {
    const known = arrays.get(tracks);
    if (known) return known;
    let at = 0;
    for (let i = before.length - 1; i >= 0; i--) {
      const found = tracks.findIndex((t) => t.id === before[i]);
      if (found !== -1) {
        at = found + 1;
        break;
      }
    }
    const next = [...tracks.slice(0, at), track, ...tracks.slice(at)];
    arrays.set(tracks, next);
    return next;
  };
  const withEntry = (mixer: Mixer): Mixer => {
    const known = mixers.get(mixer);
    if (known) return known;
    const next = seedMixer(mixer, [track]);
    mixers.set(mixer, next);
    return next;
  };
  return (state) => {
    const known = states.get(state);
    if (known) return known;
    const next = { ...state, tracks: withTrack(state.tracks), mixer: withEntry(state.mixer) };
    states.set(state, next);
    return next;
  };
}

/**
 * A function that puts a clip that is not an undo step into a saved state
 * (#994), at the end of the clips of its track: only where the state holds
 * the track and `fits` accepts the track's clips with it (D5: an added clip
 * that would overlap a clip of an older state is left out of that state).
 * The one `clip` object goes into every state. Memoized per track object, so
 * states that shared a track (or a tracks array) go on sharing one;
 * `current` is the current track and tracks array before and after the add,
 * so that a saved state that held the same objects gets the current ones (the
 * history's walks map each object once, and a walk tells a changed state by its
 * object, review of #995). The caller takes an older
 * clip of that id out first (D4).
 */
export function stateWithClip(
  trackId: TrackId,
  clip: SavedTrack['clips'][number],
  fits: (track: SavedTrack, before: SavedTrack) => boolean,
  current?: {
    track: readonly [SavedTrack, SavedTrack];
    tracks: readonly [Tracks, Tracks];
  }
): (state: SavedState) => SavedState {
  const tracks = new Map<SavedTrack, SavedTrack>(current ? [current.track] : []);
  const arrays = new Map<Tracks, Tracks>(current ? [current.tracks] : []);
  const states = new Map<SavedState, SavedState>();
  const withClip = (track: SavedTrack): SavedTrack => {
    const known = tracks.get(track);
    if (known) return known;
    const candidate = { ...track, clips: [...track.clips, clip] };
    const next = fits(candidate, track) ? candidate : track;
    tracks.set(track, next);
    return next;
  };
  return (state) => {
    const known = states.get(state);
    if (known) return known;
    const track = state.tracks.find((t) => t.id === trackId);
    const replaced = track && withClip(track);
    let next = state;
    if (track && replaced !== track) {
      let array = arrays.get(state.tracks);
      if (!array) {
        array = state.tracks.map((t) => (t === track ? replaced! : t));
        arrays.set(state.tracks, array);
      }
      next = { ...state, tracks: array };
    }
    states.set(state, next);
    return next;
  };
}

/**
 * Write with `write` (`stateWithMixerValues`) into every saved state: each
 * undo and redo step and an open transaction's base. A step that no longer
 * differs from the state next to it is then dropped (`dropRepeats`): next to
 * the newest step is the base while a transaction is open, else `current`.
 */
export function writeThrough(
  history: History,
  base: TransactionBase | null,
  current: SavedState,
  write: (state: SavedState) => SavedState
): { history: History; base: TransactionBase | null } {
  const nextBase = base && { ...base, state: write(base.state) };
  return {
    history: dropRepeats(mapHistoryStates(history, write), nextBase?.state ?? current),
    base: nextBase,
  };
}
