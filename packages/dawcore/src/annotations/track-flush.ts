/**
 * The flush of a track's owner (what the observer reports, the entry rules, the ids):
 * the store, the life-long observer, the element links, the commit and the take-over of
 * a move. `TrackAnnotations` (track-annotations.ts) adds the public reads and writes and
 * the judgement hooks. Internal.
 */
import { createAnnotationStore } from '@waveform-playlist/core';
import type { AnnotationData, AnnotationStore } from '@waveform-playlist/core';
import { reconcileStable } from './reconcile-stable';
import type { Carried, ChildView, ReconcileResult } from './reconcile';
import { annotationChildren, childViews, summarizeRecords } from './track-records';
import { RefusalWarnings } from './track-records';
import type { AnnotationChild } from './track-records';
import { Listeners } from './track-events';
import { TrackLinks, applyTextPatches } from './track-links';
import type { TextPatches } from './track-links';
import { TrackSelection } from './track-selection';
import { changedDuringJudgement, handOffMoves, noteRecordsTaken } from './track-judgement';
import { captureElements, detachedBy, forgetStash } from './track-registry';
import { keepStash, linkOwners, noteChange, splitLeavers } from './track-registry';
import { stashOf, stashValues } from './track-registry';
import type { TrackAnnotations } from './track-annotations';

type Mode = 'read' | 'judge';
export type Result = ReconcileResult<AnnotationChild>;
export type IdsChange = { renamed: ReadonlyMap<string, string>; removed: ReadonlySet<string> };
/** The list a plan was made over when it is not the store's: without a drag's moves. */
type Unmoved = readonly AnnotationData[] | null;
type Taken = Array<{ el: AnnotationChild; from: TrackAnnotations; id: string }>;
type Plan = {
  result: Result;
  before: readonly AnnotationData[];
  current: readonly AnnotationData[];
  unmoved: Unmoved;
  text: TextPatches;
  mode: Mode;
};

/** What the observer watches: childList, text and `id` changes anywhere under the host. */
const OBSERVED: MutationObserverInit = {
  childList: true,
  characterData: true,
  attributes: true,
  attributeFilter: ['id'],
  subtree: true,
};

/**
 * The moves of an edge drag that is not released. `without`: a list without them.
 * `onto`: `next`, a change of `from` (the store's list `held`, without them), with them on top again,
 * after the ids in `renamed` changed; `next` alone when they no longer fit. The drag
 * goes on from that list, unless `undo` is called. Without `onto` the drag
 * is over: the flush that takes the dragged annotation out takes the moves back too.
 */
export interface Unreleased {
  without(list: readonly AnnotationData[]): readonly AnnotationData[];
  onto?(
    held: readonly AnnotationData[],
    from: readonly AnnotationData[],
    next: readonly AnnotationData[],
    renamed?: ReadonlyMap<string, string>
  ): { list: readonly AnnotationData[]; undo: () => void };
}

export abstract class TrackFlush {
  /** No `beforeChange`: the page cannot write it, and every write is valid by construction. */
  protected readonly store: AnnotationStore = createAnnotationStore([]);
  protected readonly observer: MutationObserver;
  protected readonly links = new TrackLinks();
  protected readonly selection: TrackSelection;
  protected readonly beforeRemove = new Listeners<ReadonlySet<string>>();
  protected readonly idsChanged = new Listeners<IdsChange>();
  protected readonly detached = new Set<AnnotationChild>();
  protected readonly warnings: RefusalWarnings;
  /** Elements whose release already told `onBeforeRemove` (a take-over in progress). */
  protected readonly releasing = new Set<Element>();
  /** Children left waiting by the last flush (read by the judgement). */
  protected waiting: AnnotationChild[] = [];
  /** Linked elements now children of another track, which decides the move. */
  protected moveOuts: AnnotationChild[] = [];
  protected unreleased: Unreleased | null = null;
  protected needsFlush = true;
  protected flushing = false;
  protected judging = false;
  private flushQueued = false;

  /** This owner as the registry knows it. */
  protected abstract get self(): TrackAnnotations;
  protected abstract scheduleJudgement(): void;
  /** Something is left for the judgement after a read flush. */
  protected abstract unsettled(result: Result): boolean;
  /** At the judgement: detach and warn for what `result` refused. */
  protected abstract judgeRefusals(result: Result): void;

  constructor(protected readonly host: HTMLElement) {
    this.selection = new TrackSelection(host, () => this.store.getAnnotations());
    this.warnings = new RefusalWarnings(host);
    // Created with the track and never disconnected; it runs out of the page too.
    this.observer = new MutationObserver((records) => {
      this.intake(records);
      this.flush();
    });
    this.observer.observe(host, OBSERVED);
  }

  /** Read flush: applies, refuses nothing; schedules the judgement when something waits. */
  flush(): void {
    this.runFlush('read');
  }

  // --- Releases (a move out of this track) ---

  /**
   * A refused move (it drops the annotation from this track): fires `onBeforeRemove`
   * unless `collectRelease` already did, then removes the element's annotation here in
   * one `store.update`; its values.
   */
  releaseTo(el: Element): Carried | null {
    const child = el as AnnotationChild;
    const values = this.collectRelease(child);
    const id = this.links.idOf(child);
    if (!values || id === undefined) return null;
    this.removeMoved([child], new Set([id]));
    return values;
  }

  /**
   * Step 1 of a release, before any commit: a drag of the annotation cancels here.
   * The values returned have no unreleased move of a drag (`peek`).
   */
  protected collectRelease(el: AnnotationChild): Carried | null {
    const id = this.links.idOf(el);
    if (id === undefined) return null;
    if (!this.releasing.has(el)) {
      this.releasing.add(el);
      this.beforeRemove.emit(new Set([id]));
    }
    const data = this.peek(el);
    return data ? { data, wasSelected: this.selection.current === id } : null;
  }

  /**
   * A take-over, before the taking track's commit: this track stops linking the element
   * but keeps its annotation (unlinked, so it still holds its id) until `removeTaken`
   * after that commit. A flush here in between (a subscriber of another commit) then
   * cannot link the element again. Returns the put-back for a failed commit.
   */
  protected yieldLink(el: AnnotationChild): () => void {
    const restoreLinks = this.links.snapshot();
    const moveOuts = this.moveOuts;
    this.links.unlink(el);
    this.moveOuts = this.moveOuts.filter((e) => e !== el);
    const restorePending = this.releasePending(el);
    return () => {
      restoreLinks();
      this.moveOuts = moveOuts;
      restorePending();
    };
  }

  /**
   * An element moved to another track: what this track still holds for it besides
   * the store (the page's pending sets) goes with it. Returns the put-back for a
   * failed commit.
   */
  protected releasePending(_el: AnnotationChild): () => void {
    return () => {};
  }

  /** After the taking track's commit: the yielded annotation leaves (new, then old). */
  protected removeTaken(el: AnnotationChild, id: string): void {
    this.releasing.delete(el);
    this.removeIds(new Set([id]));
  }

  /** One commit removing the annotations of elements that moved to other tracks. */
  protected removeMoved(moved: readonly AnnotationChild[], ids: ReadonlySet<string>): void {
    for (const el of moved) {
      this.unlink(el);
      this.releasePending(el);
    }
    this.moveOuts = this.moveOuts.filter((el) => !moved.includes(el));
    this.removeIds(ids);
  }

  private removeIds(ids: ReadonlySet<string>): void {
    const announce = [...ids].some((id) => this.selection.clearIf(id));
    // The moves of a drag that is over (no `onto`) go back with the annotation it was on.
    const isOver = this.unreleased !== null && !this.unreleased.onto;
    this.store.update((current) =>
      (isOver ? this.withoutUnreleased(current) : current).filter((a) => !ids.has(a.id))
    );
    noteChange();
    if (announce) this.selection.announce();
    this.idsChanged.emit({ renamed: new Map(), removed: ids });
    // An entry or re-key that waited on these ids may go now: flush as the observer would.
    this.queueFlush();
  }

  /** Marks a flush due (a read flushes at once) and runs it in a microtask, as the observer would. */
  protected queueFlush(): void {
    this.needsFlush = true;
    if (this.flushQueued) return;
    this.flushQueued = true;
    queueMicrotask(() => {
      this.flushQueued = false;
      this.flush();
    });
  }

  /**
   * A drag in progress gives here what it has moved and may still take back
   * (`Unreleased`). Returns the function that takes it back.
   */
  setUnreleased(unreleased: Unreleased): () => void {
    this.unreleased = unreleased;
    return () => {
      this.unreleased = null;
    };
  }

  private withoutUnreleased(list: readonly AnnotationData[]): readonly AnnotationData[] {
    return this.unreleased?.without(list) ?? list;
  }

  /**
   * The store's list without the moves of a drag in progress, to judge what the page
   * put in: an unreleased move refuses nothing of the page's. Null when there are none.
   */
  protected unmoved(): readonly AnnotationData[] | null {
    const list = this.store.getAnnotations();
    const without = this.withoutUnreleased(list);
    return without === list ? null : without;
  }

  /** The element's annotation for a move into another track: without an unreleased move
   *  of a drag, with a text change not flushed yet (a text that differs from the one last
   *  seen for it). */
  protected peek(el: AnnotationChild): AnnotationData | null {
    const id = this.links.idOf(el);
    const list = this.withoutUnreleased(this.store.getAnnotations());
    const data = list.find((a) => a.id === id) ?? null;
    const lines = data ? this.links.changedLines(el) : null;
    return data && lines ? { ...data, lines } : data;
  }

  /** The element's annotation as the store holds it. */
  protected storedData(el: Element): AnnotationData | null {
    const id = this.links.idOf(el);
    if (id === undefined) return null;
    return this.store.getAnnotations().find((a) => a.id === id) ?? null;
  }

  /** The element's annotation as its reads show it (the store's here). */
  protected linkedData(el: Element): AnnotationData | null {
    return this.storedData(el);
  }

  protected unlink(el: AnnotationChild): void {
    this.links.unlink(el);
    this.releasing.delete(el);
    if (linkOwners.get(el) === this.self) linkOwners.delete(el);
  }

  // --- The flush ---

  /** Takes the records in; true when one concerns this track. */
  protected intake(records: readonly MutationRecord[]): boolean {
    if (records.length === 0) return false;
    const summary = summarizeRecords(this.host, records);
    if (summary.relevant) this.needsFlush = true;
    for (const child of summary.textChanged) {
      const owner: TrackFlush = linkOwners.get(child) ?? this;
      owner.links.noteText(child);
      owner.needsFlush = true;
    }
    // An element that waited here as a move left: the track it is linked to decides again.
    for (const node of summary.removed) {
      const owner = linkOwners.get(node as Element);
      if (owner && owner !== this.self) owner.needsFlush = true;
    }
    return summary.relevant;
  }

  protected runFlush(mode: Mode): void {
    // A read during a flush (a subscriber of the commit) sees the committed list.
    if (this.flushing) return;
    const changed = this.intake(this.observer.takeRecords());
    // A change the judgement's own listeners made is read now and judged later.
    if (changed) noteRecordsTaken(this.self);
    const effective: Mode = mode === 'judge' && changedDuringJudgement(this.self) ? 'read' : mode;
    if (effective === 'read' && !this.needsFlush && this.waiting.length === 0) return;
    const before = this.moveOuts;
    this.flushing = true;
    try {
      this.flushOnce(effective);
    } finally {
      this.flushing = false;
    }
    handOffMoves(
      this.self,
      this.moveOuts.filter((el) => !before.includes(el))
    );
  }

  /** One flush, one `store.update`; links and selection are set before the commit. */
  private flushOnce(mode: Mode): void {
    this.needsFlush = false;
    const children = annotationChildren(this.host);
    const childSet = new Set(children);
    const leavers = splitLeavers(this.self, this.links.map.keys(), childSet);
    const { removals } = leavers;
    // Every link that ends fires `onBeforeRemove` with its old id (also when an entry
    // takes the id again), before the list is read, so a drag cancel's write lands
    // before this flush's.
    const removedIds = removals.map((el) => this.links.idOf(el) as string);
    if (removedIds.length > 0) this.beforeRemove.emit(new Set(removedIds));
    const views = childViews(this.host, children);
    const moveOuts = this.releaseTakeOvers(views, leavers.moveOuts, mode);
    // From here to the commit no other code runs, so it replaces the list it read.
    const before = this.store.getAnnotations();
    const text = this.links.textPatches();
    const { result, current, unmoved } = this.plan(views, moveOuts, mode);
    const plan = { result, before, current, unmoved, text, mode };
    const { takenFrom, announce, entered } = this.commit(plan, removals, moveOuts);
    for (const { el, from, id } of takenFrom) from.removeTaken(el, id);
    this.settleDetached(childSet, entered);
    if (mode === 'judge') this.judgeRefusals(result);
    if (announce) this.selection.announce();
    if (result.renamed.size > 0 || result.removed.size > 0) {
      this.idsChanged.emit({ renamed: result.renamed, removed: result.removed });
    }
    this.waiting = result.waiting;
    this.moveOuts = moveOuts;
    if (mode === 'read' && this.unsettled(result)) this.scheduleJudgement();
  }

  /**
   * The flush's plan over the list without a drag's unreleased moves (`unmoved`), or over
   * the list as it is: when there is no drag, when nothing enters or leaves, and when only
   * there every child fits (the drag made room for it).
   */
  private plan(
    views: ReadonlyArray<ChildView<AnnotationChild>>,
    moveOuts: readonly AnnotationChild[],
    mode: Mode
  ): { result: Result; current: readonly AnnotationData[]; unmoved: Unmoved } {
    const { patches } = this.links.textPatches();
    const over = (list: readonly AnnotationData[]) => {
      const current = applyTextPatches(list, patches);
      return { current, result: this.planOver(views, moveOuts, mode, current) };
    };
    const asItIs = over(this.store.getAnnotations());
    const unmoved = this.unmoved();
    if (!unmoved) return { ...asItIs, unmoved: null };
    const without = over(unmoved);
    if (without.result.next === without.current) return { ...asItIs, unmoved: null };
    const leftOut = ({ result }: typeof without) => result.waiting.length + result.refused.length;
    if (leftOut(asItIs) < leftOut(without)) return { ...asItIs, unmoved: null };
    return { ...without, unmoved };
  }

  private planOver(
    views: ReadonlyArray<ChildView<AnnotationChild>>,
    moveOuts: readonly AnnotationChild[],
    mode: Mode,
    current: readonly AnnotationData[]
  ): Result {
    // `reconcileStable` re-keys a carried entry that asks for another id, still one commit.
    return reconcileStable({
      current,
      links: new Map([...this.links.map].filter(([el]) => !moveOuts.includes(el))),
      children: views,
      carried: this.carriedFor(
        views.map((v) => v.element),
        mode
      ),
      detached: this.detached,
      mode,
    });
  }

  /**
   * Take-overs fire `onBeforeRemove` before any commit too: a dry run names them, and
   * their tracks cancel drags now; the real plan peeks the values after that, so one
   * path carries them. The listeners can let a
   * page subscriber change other tracks (one of them can take this track's waiting
   * move-out, which frees its id), so the dry run repeats until every take-over it names
   * has been released. Returns the move-outs still linked here.
   */
  private releaseTakeOvers(
    views: ReadonlyArray<ChildView<AnnotationChild>>,
    moveOuts: readonly AnnotationChild[],
    mode: Mode
  ): AnnotationChild[] {
    for (let round = 0; round <= views.length; round++) {
      const missed = this.takeOvers(this.plan(views, moveOuts, mode).result.links).filter(
        (el) => !linkOwners.get(el)?.releasing.has(el)
      );
      if (missed.length === 0) break;
      for (const el of missed) linkOwners.get(el)?.collectRelease(el);
    }
    // A move-out another track took meanwhile is no longer this track's.
    return moveOuts.filter((el) => this.links.idOf(el) !== undefined);
  }

  /** Elements a plan enters that are linked in another track. */
  private takeOvers(links: ReadonlyMap<AnnotationChild, string>): AnnotationChild[] {
    return [...links.keys()].filter((el) => {
      const from = linkOwners.get(el);
      return this.links.idOf(el) === undefined && from !== undefined && from !== this.self;
    });
  }

  /**
   * Links and selection before the commit, then the commit (all put back when it
   * throws, and the next read tries again). Returns what follows the commit.
   */
  private commit(
    plan: Plan,
    removals: readonly AnnotationChild[],
    moveOuts: readonly AnnotationChild[]
  ) {
    const { result, before, current, unmoved, text, mode } = plan;
    const restoreLinks = this.links.snapshot();
    const selected = this.selection.current;
    const restoreElements = captureElements([...removals, ...result.links.keys()]);
    let yielded: Array<() => void> = [];
    let moved: { list: readonly AnnotationData[]; undo: () => void } | null = null;
    try {
      for (const el of removals) {
        if (mode === 'read') this.stash(el, current, text);
        this.unlink(el);
      }
      const { takenFrom, entered } = this.linkEntries(result, moveOuts);
      if (unmoved && this.unreleased?.onto) {
        moved = this.unreleased.onto(before, unmoved, result.next, result.renamed);
      }
      const next = moved?.list ?? result.next;
      yielded = takenFrom.map(({ el, from }) => from.yieldLink(el));
      const announce = this.selection.settle(next, result.renamed, result.selectedCarriedIds);
      if (next !== before) {
        this.store.update(() => next);
        noteChange();
      }
      this.links.markSeen(text);
      return { takenFrom, announce, entered };
    } catch (error) {
      moved?.undo();
      restoreLinks();
      this.selection.restore(selected);
      restoreElements();
      for (const restore of yielded) restore();
      this.needsFlush = true;
      throw error;
    }
  }

  /** Values an unlinked child brings: a live annotation elsewhere (a move), else a stash. */
  private carriedFor(
    children: readonly AnnotationChild[],
    mode: Mode
  ): Map<AnnotationChild, Carried> {
    const carried = new Map<AnnotationChild, Carried>();
    for (const el of children) {
      if (this.links.idOf(el) !== undefined) continue;
      const from = linkOwners.get(el);
      const data = from && from !== this.self ? from.peek(el) : null;
      const stash = stashOf(el);
      if (data && from) {
        // At the end of the task the page's sets may decide the entry (`entryValues`);
        // before it, a move that does not fit waits with its stored values.
        const values = mode === 'judge' ? this.entryValues(el, data, from) : data;
        carried.set(el, { data: values, wasSelected: false });
      } else if (stash) {
        // The removal stash: a return to the same track selects again.
        const values = stashValues(el, stash);
        const wasSelected = stash.owner === this.self && values.wasSelected;
        carried.set(el, { data: values.data, wasSelected });
      }
    }
    return carried;
  }

  /**
   * The values an element that moved here enters with at the end of the task: what
   * its old track holds (`from`). A hook for what the old track still keeps for it.
   */
  protected entryValues(
    _el: AnnotationChild,
    data: AnnotationData,
    _from: TrackAnnotations
  ): AnnotationData {
    return data;
  }

  /** The removal stash: a removal a read applies keeps the values until the judgement. */
  private stash(el: AnnotationChild, current: readonly AnnotationData[], text: TextPatches) {
    const id = this.links.idOf(el);
    const data = current.find((a) => a.id === id);
    const seen = text.patches.find((p) => p.el === el)?.text ?? this.links.lastSeen(el) ?? '';
    const wasSelected = this.selection.current === id;
    if (data) keepStash(this.self, el, { data, wasSelected }, seen);
  }

  /** New links. An element taken from another track entered with that track's values
   *  (`carriedFor` peeked them after the dry run's `onBeforeRemove`). */
  private linkEntries(result: Result, moveOuts: readonly AnnotationChild[]) {
    const takenFrom: Taken = [];
    const entered: AnnotationChild[] = [];
    for (const el of result.links.keys()) {
      if (this.links.idOf(el) !== undefined) continue;
      entered.push(el);
      const from = linkOwners.get(el);
      const oldId = from && from !== this.self ? from.links.idOf(el) : undefined;
      if (from && oldId !== undefined) takenFrom.push({ el, from, id: oldId });
      forgetStash(el);
    }
    const kept = moveOuts.map((el) => [el, this.links.idOf(el) as string] as const);
    this.links.replace(new Map([...result.links, ...kept]), entered);
    for (const el of result.links.keys()) linkOwners.set(el, this.self);
    return { takenFrom, entered: new Set(entered) };
  }

  /**
   * A detached element still a child here (a reorder is no change) stays detached, with
   * no second warning; one that left
   * is cleared. One refused by another track that entered here is cleared there.
   */
  private settleDetached(children: ReadonlySet<AnnotationChild>, entered: Set<AnnotationChild>) {
    for (const el of entered) {
      const refusedBy = detachedBy.get(el);
      if (refusedBy && refusedBy !== this.self) refusedBy.clearDetached(el);
    }
    for (const el of [...this.detached]) if (!children.has(el)) this.clearDetached(el);
  }

  /**
   * This track no longer refuses the element. An element is in one track's `detached` set
   * at most, the one `detachedBy` names (a refusal clears the earlier refuser first).
   */
  protected clearDetached(el: AnnotationChild): void {
    this.detached.delete(el);
    this.warnings.forget(el);
    detachedBy.delete(el);
    el._setDetached(false);
  }
}
