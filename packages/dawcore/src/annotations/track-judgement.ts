/**
 * The end-of-task judgement (spec "Entry": a refusal is final only at the end of the task)
 * and the hand-off of a move to the track it went to. Internal.
 */
import type { Carried } from './reconcile';
import type { AnnotationChild } from './track-records';
import type { TrackAnnotations } from './track-annotations';
import { changeCount, hostOwnerOfChild } from './track-registry';

/** A judgement that keeps changing (listeners that change the page on every commit) stops here. */
const ROUND_LIMIT = 32;

let session: Set<TrackAnnotations> | null = null;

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
      for (const owner of [...owners]) owner.judgeFlush();
      for (const owner of [...owners]) for (const other of owner.related()) join(owners, other);
      if (changeCount() === before && !handOffBlocked(owners)) break;
    }
  } finally {
    session = null;
    for (const owner of owners) owner.endJudging();
  }
}

function join(owners: Set<TrackAnnotations>, owner: TrackAnnotations): void {
  if (owners.has(owner)) return;
  owners.add(owner);
  owner.beginJudging();
  for (const other of owner.related()) join(owners, other);
}

function handOffBlocked(owners: ReadonlySet<TrackAnnotations>): boolean {
  const moves = [...owners].flatMap((from) =>
    from.blockedMoves(owners).map((el) => ({ from, el }))
  );
  if (moves.length === 0) return false;
  // All values first (each old track's drag cancels here), then the commits.
  const collected = moves.map(({ from, el }) => ({ from, el, carried: from.collectRelease(el) }));
  for (const owner of owners) {
    const mine: Array<{ el: AnnotationChild; carried: Carried | null }> = collected.filter(
      (move) => move.from === owner
    );
    if (mine.length > 0) owner.handOff(mine);
  }
  return true;
}
