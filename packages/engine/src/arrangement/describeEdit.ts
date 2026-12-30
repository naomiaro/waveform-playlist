/**
 * What one undo step changed, read from the two states it lies between. The
 * steps carry no label: a removal or an add that is no undo step rewrites the
 * states on both sides of one, and a label would then name what is not in it
 * any more.
 */
import {
  clipDurationUnits,
  clipTimeUnits,
  isLoadingClip,
  isMidiClip,
} from '@waveform-playlist/core';
import type {
  ArrangementEditKind,
  ArrangementTrack,
  TrackClip,
  LoadingClip,
  TrackId,
} from '@waveform-playlist/core';
import { sameRecordFields, sameTrackContent, sameTrackItself } from './history';
import type { SavedState } from './history';
import type { ArrangementEdit } from './types';
import { decidePanLaws } from './mixer';
import type { Mixer, TrackMixerValues } from './mixer';
import { isSameBeat } from './midiClips';

type AnyClip = TrackClip | LoadingClip;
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

/**
 * Whether a tempo set after the edit has moved its clips. It moved each start
 * with its beat and left the lengths of audio in seconds, so the clips no longer
 * lie where the edit put them: only the order of two starts still holds, and
 * what was cut is measured in the clip's source.
 */
type IsRetimed = boolean;

/**
 * The most grid units (3.5 ns each) two ends of one place in a clip that is
 * loading can differ by: its times can lie between two units, and its length is
 * counted from its start, which a tempo change moves.
 */
const LENGTH_SLACK = 2;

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
    if (!old || !now) return [];
    return MIXER_KINDS.filter(([key]) => old[key] !== now[key]).map(([, kind]) => ({
      kind,
      track: is,
    }));
  });
}

/** Where a clip starts in grid units; a loading clip may leave it out, and starts at 0. */
const startUnits = (clip: AnyClip): number => clipTimeUnits(clip.start ?? 0);

/** The length of a clip in grid units; that of a loading clip may not be known. */
const lengthUnits = ({ start, duration }: AnyClip): number =>
  duration == null ? Infinity : clipDurationUnits({ start: start ?? 0, duration });

/** The end of a clip in grid units; a loading clip's may not be known. */
const endUnits = (clip: AnyClip): number => startUnits(clip) + lengthUnits(clip);

/** The stretch of its source a clip plays, in grid units. */
const sourceStart = (clip: AnyClip): number => clipTimeUnits(clip.offset ?? 0);
const sourceEnd = (clip: AnyClip): number => sourceStart(clip) + lengthUnits(clip);

const sourceOf = (clip: AnyClip): unknown =>
  isLoadingClip(clip) ? clip.src : (clip.midiNotes ?? clip.audioBuffer ?? clip.waveformData);

/** Whether `part` is what a cut left of `whole`: the same audio, a stretch of what it played. */
function isPartOf(part: AnyClip, whole: AnyClip, isRetimed: IsRetimed): boolean {
  return (
    sourceOf(part) === sourceOf(whole) &&
    startUnits(part) >= startUnits(whole) &&
    sourceStart(part) >= sourceStart(whole) &&
    sourceEnd(part) <= sourceEnd(whole) + LENGTH_SLACK &&
    (isRetimed || endUnits(part) <= endUnits(whole))
  );
}

type WindowBeats = 'durationBeats' | 'offsetBeats';

/** Whether a MIDI clip has the same beats in `field`; null for audio. */
function sameBeats(field: WindowBeats, was: AnyClip, is: AnyClip): boolean | null {
  if (!isMidiClip(was) || !isMidiClip(is)) return null;
  return isSameBeat(was[field], is[field]);
}

function changeOfClip(was: AnyClip, is: AnyClip): ArrangementEditKind {
  // A MIDI clip keeps its length in beats where a move takes it to another tempo.
  // In units also the length of a clip that is loading changes with its start.
  const isSameLength =
    sameBeats('durationBeats', was, is) ??
    (was.duration === is.duration || lengthUnits(was) === lengthUnits(is));
  const isSameStart = startUnits(was) === startUnits(is);
  const isSameOffset = sameBeats('offsetBeats', was, is) ?? sourceStart(was) === sourceStart(is);
  if (!isSameLength || !isSameOffset) return 'clipTrim';
  return isSameStart ? 'clipChange' : 'clipMove';
}

/** Whether everything that is gone of `whole` lies under one of the clips that came in. */
function isCutByIncoming(
  whole: AnyClip,
  pieces: readonly AnyClip[],
  incoming: readonly AnyClip[],
  isRetimed: IsRetimed
): boolean {
  const kept = [...pieces].sort((a, b) => sourceStart(a) - sourceStart(b));
  const gone = [undefined, ...kept]
    .map((before, i) => {
      const after: AnyClip | undefined = kept[i];
      const from = before ? sourceEnd(before) : sourceStart(whole);
      const to = after ? sourceStart(after) : sourceEnd(whole);
      return { before, after, length: to - from };
    })
    .filter(({ length }) => length > LENGTH_SLACK);
  const covers = (clip: AnyClip, { before, after, length }: (typeof gone)[number]): boolean => {
    const start = startUnits(clip);
    const from = before ? endUnits(before) : startUnits(whole);
    if (!isRetimed) {
      const to = after ? startUnits(after) : endUnits(whole);
      // Where a clip that is loading ends may not be known.
      return start <= from && (endUnits(clip) >= to || (to === Infinity && endUnits(clip) > from));
    }
    const isInOrder = before ? start >= startUnits(before) : start <= startUnits(whole);
    return (
      isInOrder &&
      (!after || start <= startUnits(after)) &&
      (length === Infinity || lengthUnits(clip) >= length)
    );
  };
  return gone.length > 0 && gone.every((gap) => incoming.some((clip) => covers(clip, gap)));
}

/** What was done to the clips of a track. `held`: every clip id of the state before. */
function clipChanges({ was, is }: Pair, held: ReadonlySet<string>, isRetimed: IsRetimed): Change[] {
  const before = new Set<string>(was.clips.map((clip) => clip.id));
  const now = new Map<string, AnyClip>(is.clips.map((clip) => [clip.id, clip]));
  const fresh = is.clips.filter((clip) => !before.has(clip.id));
  const touched = was.clips
    // An edit that was taken back leaves another object with the same fields.
    .filter((whole) => {
      const same = now.get(whole.id);
      return !same || !sameRecordFields<AnyClip>(same, whole);
    })
    .map((whole) => {
      const same = now.get(whole.id);
      // The right half of a split, and the tail a take left of the clip it covers.
      // They play what comes after it: a copy of what it still plays is no part of the cut.
      const from = same ? sourceEnd(same) - LENGTH_SLACK : 0;
      const parts = fresh.filter(
        (clip) =>
          !held.has(clip.id) && sourceStart(clip) >= from && isPartOf(clip, whole, isRetimed)
      );
      return { whole, same, parts };
    });
  const leftOver = new Set(touched.flatMap(({ parts }) => parts));
  const incoming = fresh.filter((clip) => !leftOver.has(clip));

  const changed = touched.flatMap(({ whole, same, parts }): Change[] => {
    const pieces = same ? [same, ...parts] : parts;
    // What the clip that came in cut away is part of its adding.
    if (
      pieces.every((clip) => isPartOf(clip, whole, isRetimed)) &&
      isCutByIncoming(whole, pieces, incoming, isRetimed)
    ) {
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

function trackPairChanges(pair: Pair, held: ReadonlySet<string>, isRetimed: IsRetimed): Change[] {
  if (sameTrackContent(pair.was, pair.is)) return [];
  const inClips = clipChanges(pair, held, isRetimed);
  // Its name, its id, how it is drawn; or nothing told apart here, as the order of its clips.
  const isTrackItself = !sameTrackItself(pair.was, pair.is) || inClips.length === 0;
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
  const moved = after.filter((track) => explains(track.id));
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
  const isRenamed = added.length === 1 && removed.length === 1 && isSameTrack(removed[0], added[0]);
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
  const { pairs, added, removed } = matchTracks(before, after);
  const held = new Set<string>(before.tracks.flatMap((t) => t.clips.map((clip) => clip.id)));
  const isRetimed = before.tempoMoves !== after.tempoMoves;
  const inTracks = pairs.flatMap((pair) => trackPairChanges(pair, held, isRetimed));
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
  const ofTracks = kind === 'trackAdd' || kind === 'trackRemove';
  return {
    kind,
    track,
    ...(clip ? { clip } : {}),
    ...(ofTracks ? { trackIds: changes.map((change) => change.track.id) } : {}),
    count: changes.length,
  };
}
