/**
 * What one undo step changed, read from the two states it lies between. The
 * steps carry no label: a removal or an add that is no undo step rewrites the
 * states on both sides of one, and a label would then name what is not in it
 * any more.
 */
import { clipDurationUnits, clipTimeUnits, isLoadingClip } from '@waveform-playlist/core';
import type {
  ArrangementEditKind,
  ArrangementTrack,
  AudioClip,
  LoadingClip,
  TrackId,
} from '@waveform-playlist/core';
import type { SavedState } from './history';
import type { ArrangementEdit } from './types';
import { decidePanLaws } from './mixer';
import type { Mixer, TrackMixerValues } from './mixer';

type AnyClip = AudioClip | LoadingClip;
type EditFacts = Omit<ArrangementEdit, 'step'>;

/** One thing that differs between the two states. */
interface Change {
  readonly kind: ArrangementEditKind;
  readonly track: ArrangementTrack;
  readonly clip?: AnyClip;
}

const MIXER_KINDS: ReadonlyArray<readonly [keyof TrackMixerValues, ArrangementEditKind]> = [
  ['volume', 'volume'],
  ['muted', 'mute'],
  ['soloed', 'solo'],
  ['pan', 'pan'],
  ['panLaw', 'panLaw'],
];

/** A track that is in both states; its id may be another one now. */
interface Pair {
  readonly was: ArrangementTrack;
  readonly is: ArrangementTrack;
}

function mixerChangesOf(before: Mixer, after: Mixer, pairs: readonly Pair[]): Change[] {
  if (before === after) return [];
  // The first audio of a track decides its pan law (#684): no edit of its own.
  const decided = decidePanLaws(
    before,
    pairs.map(({ is }) => is)
  );
  return pairs.flatMap(({ was, is }): Change[] => {
    const old = decided.get(was.id);
    const now = after.get(is.id);
    if (!old || !now || old === now) return [];
    return MIXER_KINDS.filter(([key]) => old[key] !== now[key]).map(([, kind]) => ({
      kind,
      track: is,
    }));
  });
}

/** Where a clip starts in grid units; a loading clip may leave it out, and starts at 0. */
const startUnits = (clip: AnyClip): number => clipTimeUnits(clip.start ?? 0);

/** The end of a clip in grid units; a loading clip's length may not be known. */
const endUnits = (clip: AnyClip): number =>
  isLoadingClip(clip)
    ? startUnits(clip) + (clip.duration == null ? Infinity : clipTimeUnits(clip.duration))
    : clipTimeUnits(clip.start) + clipDurationUnits(clip);

const sourceOf = (clip: AnyClip): unknown =>
  isLoadingClip(clip)
    ? clip.src
    : (clip.midiNotes ?? clip.audioBuffer ?? clip.src ?? clip.waveformData);

/** Whether `part` is what a cut left of `whole`: the same audio, inside its span. */
function isPartOf(part: AnyClip, whole: AnyClip): boolean {
  const source = sourceOf(whole);
  return (
    source != null &&
    sourceOf(part) === source &&
    startUnits(part) >= startUnits(whole) &&
    endUnits(part) <= endUnits(whole)
  );
}

const areApart = (a: AnyClip, b: AnyClip): boolean =>
  startUnits(a) >= endUnits(b) || startUnits(b) >= endUnits(a);

function changeOfClip(was: AnyClip, is: AnyClip): ArrangementEditKind {
  const isSameLength =
    isLoadingClip(was) || isLoadingClip(is)
      ? was.duration === is.duration
      : clipDurationUnits(was) === clipDurationUnits(is);
  const isSameStart = startUnits(was) === startUnits(is);
  const isSameOffset = clipTimeUnits(was.offset ?? 0) === clipTimeUnits(is.offset ?? 0);
  if (!isSameLength || !isSameOffset) return 'clipTrim';
  return isSameStart ? 'clipChange' : 'clipMove';
}

/** Whether everything that is gone of `whole` lies under one of the clips that came in. */
function isCutByIncoming(
  whole: AnyClip,
  pieces: readonly AnyClip[],
  incoming: readonly AnyClip[]
): boolean {
  const kept = [...pieces].sort((a, b) => startUnits(a) - startUnits(b));
  const from = [startUnits(whole), ...kept.map(endUnits)];
  const to = [...kept.map(startUnits), endUnits(whole)];
  const gone = from
    .map((start, i) => ({ start, end: to[i] }))
    .filter(({ start, end }) => end > start);
  return (
    gone.length > 0 &&
    gone.every(({ start, end }) =>
      incoming.some(
        (clip) =>
          startUnits(clip) <= start &&
          // Where a clip that is loading ends may not be known.
          (endUnits(clip) >= end || (end === Infinity && endUnits(clip) > start))
      )
    )
  );
}

/** What was done to the clips of a track. `held`: every clip id of the state before. */
function clipChanges({ was, is }: Pair, held: ReadonlySet<string>): Change[] {
  if (was.clips === is.clips) return [];
  const before = new Set<string>(was.clips.map((clip) => clip.id));
  const now = new Map<string, AnyClip>(is.clips.map((clip) => [clip.id, clip]));
  const fresh = is.clips.filter((clip) => !before.has(clip.id));
  const touched = was.clips
    .filter((whole) => now.get(whole.id) !== whole)
    .map((whole) => {
      const same = now.get(whole.id);
      // The right half of a split, and the tail a take left of the clip it covers.
      const parts = fresh.filter(
        (clip) => !held.has(clip.id) && isPartOf(clip, whole) && (!same || areApart(clip, same))
      );
      return { whole, same, parts };
    });
  const leftOver = new Set(touched.flatMap(({ parts }) => parts));
  const incoming = fresh.filter((clip) => !leftOver.has(clip));

  const changed = touched.flatMap(({ whole, same, parts }): Change[] => {
    const pieces = same ? [same, ...parts] : parts;
    // What the clip that came in cut away is part of its adding.
    if (pieces.every((clip) => isPartOf(clip, whole)) && isCutByIncoming(whole, pieces, incoming)) {
      return [];
    }
    if (pieces.length === 0) return [{ kind: 'clipRemove', track: is, clip: whole }];
    if (pieces.length === 1) {
      return [{ kind: changeOfClip(whole, pieces[0]), track: is, clip: pieces[0] }];
    }
    // The halves are named "x (1)" and "x (2)": what was split is "x".
    return [{ kind: 'clipSplit', track: is, clip: { ...pieces[0], name: whole.name } }];
  });
  return [
    ...changed.filter(({ kind }) => kind === 'clipRemove'),
    ...incoming.map(
      (clip): Change => ({ kind: held.has(clip.id) ? 'clipMove' : 'clipAdd', track: is, clip })
    ),
    ...changed.filter(({ kind }) => kind !== 'clipRemove'),
  ];
}

/** Whether a field of the track itself is another one: its name, its id, how it is drawn. */
function hasOwnChange({ was, is }: Pair): boolean {
  const fields = (track: ArrangementTrack) =>
    Object.entries(track).filter(([key, value]) => key !== 'clips' && value !== undefined);
  const now = new Map(fields(is));
  const old = fields(was);
  return old.length !== now.size || old.some(([key, value]) => !Object.is(now.get(key), value));
}

function trackPairChanges(pair: Pair, held: ReadonlySet<string>): Change[] {
  if (pair.was === pair.is) return [];
  const inClips = clipChanges(pair, held);
  // Also when nothing that is told apart here differs: the order of the clips, say.
  const isTrackItself = hasOwnChange(pair) || inClips.length === 0;
  return isTrackItself ? [{ kind: 'trackChange', track: pair.is }, ...inClips] : inClips;
}

/** The track whose move alone makes the one order the other; `hint` when it does. */
function movedTrack(
  before: readonly ArrangementTrack[],
  after: readonly ArrangementTrack[],
  hint: TrackId | undefined
): ArrangementTrack | undefined {
  const without = (tracks: readonly ArrangementTrack[], id: TrackId) =>
    tracks.filter((track) => track.id !== id);
  const explains = (id: TrackId) => {
    const others = without(after, id);
    return without(before, id).every((track, i) => track.id === others[i].id);
  };
  const candidates = after.filter((track, i) => track.id !== before[i].id);
  const moved = candidates.filter((track) => explains(track.id));
  return moved.find((track) => track.id === hint) ?? moved[0];
}

/** Whether the one track is the other with another id: it holds the same clips. */
const isSameTrack = (was: ArrangementTrack, is: ArrangementTrack): boolean =>
  was.clips.length === is.clips.length &&
  was.clips.every((clip, i) => clip.id === is.clips[i].id) &&
  (was.clips.length > 0 || was.name === is.name);

/** The tracks that are in both states, those that came and those that went. */
function matchTracks(before: SavedState, after: SavedState) {
  const old = new Map<string, ArrangementTrack>(before.tracks.map((track) => [track.id, track]));
  const now = new Set<string>(after.tracks.map((track) => track.id));
  const added = after.tracks.filter((track) => !old.has(track.id));
  const removed = before.tracks.filter((track) => !now.has(track.id));
  const isRenamed =
    added.length === 1 &&
    removed.length === 1 &&
    before.tracks.indexOf(removed[0]) === after.tracks.indexOf(added[0]) &&
    isSameTrack(removed[0], added[0]);
  const pairs = after.tracks.flatMap((is): Pair[] => {
    const was = old.get(is.id) ?? (isRenamed ? removed[0] : undefined);
    return was ? [{ was, is }] : [];
  });
  return isRenamed ? { pairs, added: [], removed: [] } : { pairs, added, removed };
}

function orderChange(
  before: SavedState,
  pairs: readonly Pair[],
  moved: TrackId | undefined
): Change[] {
  if (pairs.length < 2) return [];
  const isOf = new Map(pairs.map(({ was, is }) => [was, is]));
  const was = before.tracks.flatMap((track) => isOf.get(track) ?? []);
  const is = pairs.map((pair) => pair.is);
  if (was.every((track, i) => track === is[i])) return [];
  const track = movedTrack(was, is, moved);
  return [track ? { kind: 'trackMove', track } : { kind: 'several', track: is[0] }];
}

/**
 * The edit that leads from `before` to `after`, or null when they do not
 * differ. `moved`: the track the app moved, which two neighbours that changed
 * places do not say.
 */
export function describeEdit(
  before: SavedState,
  after: SavedState,
  moved?: TrackId
): EditFacts | null {
  if (before.tracks === after.tracks && before.mixer === after.mixer) return null;
  const { pairs, added, removed } = matchTracks(before, after);
  const held = new Set<string>(before.tracks.flatMap((t) => t.clips.map((clip) => clip.id)));
  const inTracks = pairs.flatMap((pair) => trackPairChanges(pair, held));
  // A clip that is on another track now has moved, and is not removed too.
  const elsewhere = new Set(
    inTracks.filter(({ kind }) => kind === 'clipMove').map(({ clip }) => clip?.id)
  );
  const changes: readonly Change[] = [
    ...added.map((track): Change => ({ kind: 'trackAdd', track })),
    ...removed.map((track): Change => ({ kind: 'trackRemove', track })),
    ...inTracks.filter(({ kind, clip }) => kind !== 'clipRemove' || !elsewhere.has(clip?.id)),
    ...orderChange(before, pairs, moved),
    ...mixerChangesOf(before.mixer, after.mixer, pairs),
  ];
  if (changes.length === 0) return null;
  const [{ kind, track, clip }] = changes;
  if (kind === 'several' || changes.some((change) => change.kind !== kind)) {
    return { kind: 'several', count: changes.length };
  }
  return { kind, track, ...(clip ? { clip } : {}), count: changes.length };
}
