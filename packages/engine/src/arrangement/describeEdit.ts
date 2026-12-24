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

function mixerChangesOf(before: Mixer, after: Mixer, tracks: readonly ArrangementTrack[]) {
  if (before === after) return [];
  return tracks.flatMap((track): Change[] => {
    const was = before.get(track.id);
    const is = after.get(track.id);
    if (!was || !is || was === is) return [];
    return MIXER_KINDS.filter(([key]) => was[key] !== is[key]).map(([, kind]) => ({ kind, track }));
  });
}

/** Where a clip starts in grid units; a loading clip may leave it out, and starts at 0. */
const startUnits = (clip: AnyClip): number => clipTimeUnits(clip.start ?? 0);

/** The end of a clip in grid units; a loading clip's length may not be known. */
const endUnits = (clip: AnyClip): number =>
  isLoadingClip(clip) ? Infinity : clipTimeUnits(clip.start) + clipDurationUnits(clip);

const sourceOf = (clip: AnyClip): unknown =>
  isLoadingClip(clip) ? clip.src : (clip.audioBuffer ?? clip.src ?? clip.waveformData);

/** Whether `part` is what a cut left of `whole`: the same audio, inside its span. */
function isPartOf(part: AnyClip, whole: AnyClip): boolean {
  return (
    sourceOf(part) === sourceOf(whole) &&
    startUnits(part) >= startUnits(whole) &&
    endUnits(part) <= endUnits(whole)
  );
}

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

/** What a track that is in both states had done to it. `held`: every clip id of the state before. */
function changesInTrack(
  was: ArrangementTrack,
  is: ArrangementTrack,
  held: ReadonlySet<string>
): Change[] {
  if (was === is) return [];
  const before = new Map<string, AnyClip>(was.clips.map((clip) => [clip.id, clip]));
  const kept = new Set<string>(is.clips.map((clip) => clip.id));
  const fresh = is.clips.filter((clip) => !before.has(clip.id));
  // The right half of a split, and the tail a take left of the clip it covers.
  const isLeftOver = (clip: AnyClip) =>
    !held.has(clip.id) && was.clips.some((whole) => isPartOf(clip, whole));

  const added = fresh.filter((clip) => !isLeftOver(clip));
  if (added.length > 0) {
    // What the clip that came in cut away is part of its adding.
    return added.map((clip) => ({
      kind: held.has(clip.id) ? 'clipMove' : 'clipAdd',
      track: is,
      clip,
    }));
  }
  const changed = is.clips.flatMap((clip): Change[] => {
    const old = before.get(clip.id);
    if (!old || old === clip) return [];
    const isCut = fresh.some((half) => isPartOf(half, old));
    if (!isCut) return [{ kind: changeOfClip(old, clip), track: is, clip }];
    // The halves are named "x (1)" and "x (2)": what was split is "x".
    return [{ kind: 'clipSplit', track: is, clip: { ...clip, name: old.name } }];
  });
  const removed = was.clips
    .filter((clip) => !kept.has(clip.id))
    .map((clip): Change => ({ kind: 'clipRemove', track: is, clip }));
  if (changed.length + removed.length > 0) return [...removed, ...changed];
  return [{ kind: 'trackChange', track: is }];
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

function trackChanges(before: SavedState, after: SavedState): Change[] {
  if (before.tracks === after.tracks) return [];
  const old = new Map<string, ArrangementTrack>(before.tracks.map((track) => [track.id, track]));
  const now = new Set<string>(after.tracks.map((track) => track.id));
  const added = after.tracks.filter((track) => !old.has(track.id));
  const removed = before.tracks.filter((track) => !now.has(track.id));
  // A track that was given another id is the same track.
  if (added.length === 1 && removed.length === 1) {
    const place = after.tracks.indexOf(added[0]);
    if (before.tracks.indexOf(removed[0]) === place) {
      return [{ kind: 'trackChange', track: added[0] }];
    }
  }
  const held = new Set<string>(before.tracks.flatMap((t) => t.clips.map((clip) => clip.id)));
  const inTracks = after.tracks.flatMap((track) => {
    const was = old.get(track.id);
    return was ? changesInTrack(was, track, held) : [];
  });
  // A clip that is on another track now has moved, and is not removed too.
  const elsewhere = new Set(
    inTracks.filter(({ kind }) => kind === 'clipMove').map(({ clip }) => clip?.id)
  );
  return [
    ...added.map((track): Change => ({ kind: 'trackAdd', track })),
    ...removed.map((track): Change => ({ kind: 'trackRemove', track })),
    ...inTracks.filter(({ kind, clip }) => kind !== 'clipRemove' || !elsewhere.has(clip?.id)),
  ];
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
  const inTracks = trackChanges(before, after);
  const changes =
    inTracks.length > 0 ? inTracks : mixerChangesOf(before.mixer, after.mixer, after.tracks);
  if (changes.length === 0) {
    const isSameOrder =
      before.tracks.length === after.tracks.length &&
      before.tracks.every((track, i) => track.id === after.tracks[i].id);
    if (isSameOrder) return null;
    const track = movedTrack(before.tracks, after.tracks, moved);
    return track ? { kind: 'trackMove', track, count: 1 } : { kind: 'several', count: 1 };
  }
  const [{ kind, track, clip }] = changes;
  if (changes.some((change) => change.kind !== kind)) {
    return { kind: 'several', count: changes.length };
  }
  return { kind, track, ...(clip ? { clip } : {}), count: changes.length };
}
