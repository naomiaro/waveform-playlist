/**
 * The end-of-task judgement (spec "Entry": a refusal is final only at the end of the task)
 * and the hand-off of a move to the track it went to. Internal.
 *
 * The judgement reaches each track through a port the track registers when it is made;
 * the methods behind it are private to `TrackAnnotations`, so the object `ownerOf()` and
 * `ownerForHost()` return offers only the owner's own interface.
 */
import type { Carried } from './reconcile';
import type { AnnotationChild } from './track-records';
import type { TrackAnnotations } from './track-annotations';
import { changeCount, hostOwnerOfChild } from './track-registry';

/** What the judgement needs of a track. */
export interface JudgementPort {
  /** The judgement starts: no timer of its own, and a read flush first. */
  begin(): void;
  /** One judging flush (a read one when the page changed the track during the judgement). */
  judgeFlush(): void;
  /** The judgement ends: the stash goes, and the track judges again later when needed. */
  end(): void;
  /** Tracks this one's judgement involves: where its moves and stashes wait, and back. */
  related(): TrackAnnotations[];
  /** R12: its moves still waiting in a judged track for a reason other than parsing. */
  blockedMoves(judged: ReadonlySet<TrackAnnotations>): AnnotationChild[];
  /** Step 1 of a release (R7): `onBeforeRemove`, then the values. */
  collectRelease(el: AnnotationChild): Carried | null;
  /** R12: removes the moved annotations in one commit; their values wait in its stash. */
  handOff(moves: ReadonlyArray<{ el: AnnotationChild; carried: Carried | null }>): void;
}

/** A judgement that keeps changing (listeners that change the page on every commit) stops here. */
const ROUND_LIMIT = 32;

const ports = new WeakMap<TrackAnnotations, JudgementPort>();
let session: Set<TrackAnnotations> | null = null;
/** Tracks that took a relevant record while the judgement ran (fix 5): they read, not judge. */
const changedDuring = new Set<TrackAnnotations>();

/** Called once by each `TrackAnnotations` when it is made; a second call is refused. */
export function registerJudgementPort(owner: TrackAnnotations, port: JudgementPort): void {
  if (ports.has(owner)) {
    throw new Error('[dawcore] internal: an annotation track registers its judgement port once');
  }
  ports.set(owner, port);
}

function portOf(owner: TrackAnnotations): JudgementPort {
  const port = ports.get(owner);
  if (!port) throw new Error('[dawcore] internal: an annotation track without a judgement port');
  return port;
}

/**
 * A track took records that concern it. A timer task starts with every observer's queue
 * empty (the callbacks ran at the last checkpoint), so during a judgement such records
 * were made by the judgement's own listeners, in any track, joined to it yet or not.
 */
export function noteRecordsTaken(owner: TrackAnnotations): void {
  if (session) changedDuring.add(owner);
}

/** True when the page changed `owner` during the judgement running now. */
export function changedDuringJudgement(owner: TrackAnnotations): boolean {
  return session !== null && changedDuring.has(owner);
}

/**
 * "Entry": a move is decided by the track the element is in now. Each move-out is
 * handed to that track once, when the flush first finds it (not on every read while it
 * waits), so two crossing moves do not ask each other again and again: a second level
 * of hand-off needs a move-out the first level's flush has not seen yet.
 */
export function handOffMoves(from: TrackAnnotations, moved: readonly AnnotationChild[]): void {
  for (const el of moved) {
    const to = hostOwnerOfChild(el);
    if (to && to !== from) to.flush();
  }
}

/**
 * Judges `start` together with every track its waiting moves and stashes involve, in
 * rounds until a round changes no store. Ruling R12: moves still waiting then (a swap of
 * two same-id elements, a cycle) are handed off together, their values collected before
 * any commit, and the next round enters or refuses them.
 */
export function runJudgement(start: TrackAnnotations): void {
  if (session) return;
  const owners = new Set<TrackAnnotations>();
  session = owners;
  try {
    join(owners, start);
    for (let round = 0; round < ROUND_LIMIT; round++) {
      const before = changeCount();
      for (const owner of [...owners]) portOf(owner).judgeFlush();
      for (const owner of [...owners]) {
        for (const other of portOf(owner).related()) join(owners, other);
      }
      if (changeCount() === before && !handOffBlocked(owners)) break;
    }
  } finally {
    // Each track's end reads whether it changed meanwhile; then the session closes.
    for (const owner of owners) portOf(owner).end();
    session = null;
    changedDuring.clear();
  }
}

function join(owners: Set<TrackAnnotations>, owner: TrackAnnotations): void {
  if (owners.has(owner)) return;
  owners.add(owner);
  portOf(owner).begin();
  for (const other of portOf(owner).related()) join(owners, other);
}

function handOffBlocked(owners: ReadonlySet<TrackAnnotations>): boolean {
  const moves = [...owners].flatMap((from) =>
    portOf(from)
      .blockedMoves(owners)
      .map((el) => ({ from, el }))
  );
  if (moves.length === 0) return false;
  // All values first (each old track's drag cancels here), then the commits.
  const collected = moves.map(({ from, el }) => ({
    from,
    el,
    carried: portOf(from).collectRelease(el),
  }));
  for (const owner of owners) {
    const mine = collected.filter((move) => move.from === owner);
    if (mine.length > 0) portOf(owner).handOff(mine);
  }
  return true;
}
