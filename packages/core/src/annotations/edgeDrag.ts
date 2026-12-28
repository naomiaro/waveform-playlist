import type { AnnotationData } from '../types/annotations';
import { putEdge } from './edgeMove';
import { beatUnits } from '../beatTime';
import type { SongTempo } from '../tempoMap';
import type { AnnotationEdge, AnnotationEdgeLimits } from './edgeTypes';
import { annotationListProblem, compareAnnotationOrder, isBeatBasedAnnotation } from './listRules';

type ById = ReadonlyMap<string, AnnotationData>;

/**
 * The record of one drag of an annotation's edge: a value that whoever runs
 * the drag keeps while it lasts. Each function that moves the drag on returns
 * the next one.
 */
export interface AnnotationEdgeDrag {
  /** The dragged annotation. */
  readonly id: string;
  readonly edge: AnnotationEdge;
  /** The edge at the press: its seconds, and its beat in a beat-based list. */
  readonly from: { readonly seconds: number; readonly beat: number | null };
  /**
   * Each annotation without the drag's moves: as it was at the press, or, for
   * any but the dragged one, as the app has left it since.
   */
  readonly before: ById;
  /** The annotations the drag has moved, as it wants them; one moved back stays here. */
  readonly touched: ById;
  /**
   * Those annotations as the list held them when the drag last read it. An
   * edge that differs from it is one the app moved.
   */
  readonly seen: ById;
}

/** One move of the pointer. */
export interface AnnotationEdgeDragMove extends AnnotationEdgeLimits {
  /**
   * How far the pointer is from its press: in seconds, and in beats where the
   * view is even in beats (else a beat-based edge goes by the seconds).
   */
  by: { seconds: number; beats?: number };
  /** The tempo for a beat-based list; null when there is none. */
  tempo: SongTempo | null;
  /**
   * Where the edge snaps to. `seconds` is asked in a list in seconds, and in a
   * beat-based one without `beat`: its answer becomes beats through the tempo
   * (a line of a ruler drawn in time, or in beats of its own tempo).
   */
  snap?: { seconds?(at: number): number; beat?(at: number): number };
}

const byId = (list: Iterable<AnnotationData>): ById => new Map([...list].map((a) => [a.id, a]));

/** Each edge as the fields that hold it, the one that counts first. */
const BEAT_EDGES = [
  ['startBeat', 'start'],
  ['endBeat', 'end'],
] as const;
const SECONDS_EDGES = [['start'], ['end']] as const;
const edgesOf = (a: AnnotationData) => (isBeatBasedAnnotation(a) ? BEAT_EDGES : SECONDS_EDGES);

/** True when `a` and `b` are at the same times: their beats, or their seconds and a lone beat. */
function atSameTimes(a: AnnotationData, b: AnnotationData): boolean {
  const isSameBeats =
    (a.startBeat ?? null) === (b.startBeat ?? null) && (a.endBeat ?? null) === (b.endBeat ?? null);
  if (!isSameBeats || isBeatBasedAnnotation(a)) return isSameBeats;
  return a.start === b.start && a.end === b.end;
}

/**
 * True when the drag is over: the dragged annotation is gone, or its times
 * are not the ones the drag last left it with, so the app has changed them.
 */
function isOver(drag: AnnotationEdgeDrag, held: readonly AnnotationData[]): boolean {
  const last = drag.seen.get(drag.id) ?? drag.before.get(drag.id);
  const now = held.find((a) => a.id === drag.id);
  return !now || !last || !atSameTimes(now, last);
}

/**
 * `held` with the edges it has in `wanted`, but for those the app moved since
 * `seen`. An edge at its wanted beat keeps the seconds it has: they follow the
 * tempo, which may be another one since.
 */
function withEdgesOf(
  held: AnnotationData,
  wanted: AnnotationData | undefined,
  seen: AnnotationData | undefined
): AnnotationData {
  if (!wanted || !seen) return held;
  const fields = edgesOf(held)
    .filter(([unit]) => held[unit] === seen[unit] && held[unit] !== wanted[unit])
    .flat()
    .filter((field) => held[field] !== wanted[field]);
  if (fields.length === 0) return held;
  return { ...held, ...Object.fromEntries(fields.map((field) => [field, wanted[field]])) };
}

/** `held` with the drag's moved annotations as in `wanted`; `held` itself when none differs. */
function overlay(drag: AnnotationEdgeDrag, held: readonly AnnotationData[], wanted: ById) {
  const next = held.map((a) =>
    drag.touched.has(a.id) ? withEdgesOf(a, wanted.get(a.id), drag.seen.get(a.id)) : a
  );
  return next.some((a, i) => a !== held[i]) ? next : held;
}

/**
 * The record of a drag that begins on one edge of the annotation `id` in
 * `current`, or null when it is not there.
 */
export function startAnnotationEdgeDrag(
  current: readonly AnnotationData[],
  id: string,
  edge: AnnotationEdge
): AnnotationEdgeDrag | null {
  const annotation = current.find((a) => a.id === id);
  if (!annotation) return null;
  const beat = (edge === 'start' ? annotation.startBeat : annotation.endBeat) as number;
  return {
    id,
    edge,
    from: { seconds: annotation[edge], beat: isBeatBasedAnnotation(annotation) ? beat : null },
    before: byId(current),
    touched: new Map(),
    seen: new Map(),
  };
}

/**
 * `held`, the list as it is stored now, with the drag's moves on top: what is
 * drawn during the drag, and what a release writes. An edge of a neighbour
 * that the app moved since stays where the app put it. `held` itself when
 * nothing differs.
 *
 * Null when the drag is over: the dragged annotation is gone, or the app has
 * changed its times (`start`, `end`, `startBeat` or `endBeat`; in a beat-based
 * list the beats alone, whose seconds follow them). What is written then is
 * `annotationsBeforeEdgeDrag`. A change to a neighbour or to any other annotation does not
 * end the drag.
 */
export function annotationsDuringEdgeDrag(
  drag: AnnotationEdgeDrag,
  held: readonly AnnotationData[]
): readonly AnnotationData[] | null {
  return isOver(drag, held) ? null : overlay(drag, held, drag.touched);
}

/** The rules of a list hold for `list`, in whatever order it is. */
const isValid = (list: readonly AnnotationData[]) =>
  annotationListProblem([...list].sort(compareAnnotationOrder)) === null;

/**
 * `held` without the drag's moves: what every end of a drag but a release
 * writes. An edge the app moved since stays where the app put it, also on the
 * dragged annotation. `held` itself when nothing differs.
 *
 * Once the drag is over (`annotationsDuringEdgeDrag`) the app's list comes
 * first: when an old place is taken now, the edges stay where the drag had
 * them. While the drag goes on they all go back, and the list can break a rule
 * (the app added an annotation where an edge was): the store refuses it.
 */
export function annotationsBeforeEdgeDrag(
  drag: AnnotationEdgeDrag,
  held: readonly AnnotationData[]
): readonly AnnotationData[] {
  const back = overlay(drag, held, drag.before);
  return isOver(drag, held) && !isValid(back) ? held : back;
}

/** Where the pointer puts the edge: in seconds, or in beats with a tempo. */
function pointerEdge(
  { from }: AnnotationEdgeDrag,
  { by, snap }: AnnotationEdgeDragMove,
  tempo: SongTempo | null
): number {
  if (!tempo) {
    const at = from.seconds + by.seconds;
    return snap?.seconds ? snap.seconds(at) : at;
  }
  const beat = from.beat as number;
  if (by.beats === undefined) {
    const seconds = tempo.beatToSeconds(beat) + by.seconds;
    if (snap?.beat) return snap.beat(tempo.secondsToBeat(seconds));
    return tempo.secondsToBeat(snap?.seconds ? snap.seconds(seconds) : seconds);
  }
  const at = beat + by.beats;
  if (snap?.beat) return snap.beat(at);
  return snap?.seconds ? tempo.secondsToBeat(snap.seconds(tempo.beatToSeconds(at))) : at;
}

/**
 * One move of the pointer over `held`, the list as it is stored now: the list
 * with the edge where the pointer is, and the drag after it. The edge counts
 * from the press, so moves do not add up; the rules are those of
 * `updateAnnotationBoundaries`, over the list with the drag's earlier moves on
 * it, so a neighbour stops the edge, or is carried by it, from where it is
 * now, and one that was carried stays with the edge. A pointer back at its
 * press puts back what the drag has moved.
 *
 * Null when the drag is over (`annotationsDuringEdgeDrag`), and for a
 * beat-based list without a tempo.
 *
 * Whoever stores the list gives the drag to `storedAnnotationEdgeDrag`; whoever
 * only shows it (a preview) keeps the drag as it is returned.
 */
export function moveAnnotationEdgeDrag(
  drag: AnnotationEdgeDrag,
  held: readonly AnnotationData[],
  move: AnnotationEdgeDragMove
): { list: readonly AnnotationData[]; drag: AnnotationEdgeDrag } | null {
  const current = annotationsDuringEdgeDrag(drag, held);
  if (!current) return null;
  const index = current.findIndex((a) => a.id === drag.id);
  const isBeats = isBeatBasedAnnotation(current[index]);
  if (isBeats && !move.tempo) return null;

  const origin = annotationsBeforeEdgeDrag(drag, held);
  const { by, linkEndpoints, duration } = move;
  const tempo = isBeats ? move.tempo : null;
  const to = pointerEdge(drag, move, tempo);
  const list =
    by.seconds === 0
      ? origin
      : putEdge({
          current,
          index,
          edge: drag.edge,
          to: tempo ? beatUnits(to) : to,
          tempo,
          origin,
          linkEndpoints,
          duration,
        });
  const touched = byId(list.filter((a, i) => drag.touched.has(a.id) || a !== current[i]));
  return {
    list,
    drag: {
      ...drag,
      before: byId(origin),
      touched,
      seen: byId(held.filter((a) => touched.has(a.id))),
    },
  };
}

/**
 * The drag once its last move is stored. `held` is the list as the store has
 * it after the write: a rule of the store may have adjusted the move
 * (`beforeChange`), and that answer is no change by the app.
 */
export function storedAnnotationEdgeDrag(
  drag: AnnotationEdgeDrag,
  held: readonly AnnotationData[]
): AnnotationEdgeDrag {
  return { ...drag, seen: byId(held.filter((a) => drag.touched.has(a.id))) };
}

/**
 * The drag after annotations got new ids (`renamed`, old to new; all at once,
 * so two may swap): it goes on with the same annotations. An id that one of
 * them takes over is that one's from then on, but never the dragged one's: the
 * drag of an annotation that lost its id to another is over.
 */
export function renamedAnnotationEdgeDrag(
  drag: AnnotationEdgeDrag,
  renamed: ReadonlyMap<string, string>
): AnnotationEdgeDrag {
  if (renamed.size === 0) return drag;
  const id = renamed.get(drag.id) ?? drag.id;
  const follow = (list: ById): ById => {
    const stays = [...list.values()].filter((a) => !renamed.has(a.id));
    const moves = [...list.values()].flatMap((a) => {
      const to = renamed.get(a.id);
      if (to === undefined || (to === id && a.id !== drag.id)) return [];
      return [{ ...a, id: to }];
    });
    return byId([...stays, ...moves]);
  };
  return {
    ...drag,
    id,
    before: follow(drag.before),
    touched: follow(drag.touched),
    seen: follow(drag.seen),
  };
}
