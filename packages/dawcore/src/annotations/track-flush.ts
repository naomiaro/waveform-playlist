/**
 * The flush of a track's owner (spec "The flush", "What the observer reports", "Ids"):
 * the store, the life-long observer, the element links, the commit and the take-over of
 * a move. `TrackAnnotations` (track-annotations.ts) adds the public reads and writes and
 * the judgement hooks. Internal.
 */
import { createAnnotationStore } from '@waveform-playlist/core';
import type { AnnotationData, AnnotationStore } from '@waveform-playlist/core';
import { reconcile } from './reconcile';
import type { Carried, ChildView, ReconcileResult } from './reconcile';
import { annotationChildren, childViews, summarizeRecords } from './track-records';
import { RefusalWarnings } from './track-records';
import type { AnnotationChild } from './track-records';
import { replaceById } from './track-patch';
import { Listeners } from './track-events';
import { TrackLinks, applyTextPatches } from './track-links';
import type { TextPatches } from './track-links';
import { TrackSelection } from './track-selection';
import { handOffMoves } from './track-judgement';
import { captureElements, detachedBy, forgetStash } from './track-registry';
import { keepStash, linkOwners, noteChange, splitLeavers } from './track-registry';
import { stashOf, stashValues } from './track-registry';
import type { TrackAnnotations } from './track-annotations';

export type Mode = 'read' | 'judge';
export type Result = ReconcileResult<AnnotationChild>;
export type IdsChange = { renamed: ReadonlyMap<string, string>; removed: ReadonlySet<string> };
type Taken = Array<{ el: AnnotationChild; from: TrackAnnotations; id: string }>;
type Plan = {
  result: Result;
  before: readonly AnnotationData[];
  current: readonly AnnotationData[];
  text: TextPatches;
  mode: Mode;
};

/** "Entry": childList, text and `id` changes anywhere under the host. */
const OBSERVED: MutationObserverInit = {
  childList: true,
  characterData: true,
  attributes: true,
  attributeFilter: ['id'],
  subtree: true,
};

/** R1: a carried entry whose `id` changed before the move is re-keyed by another pass. */
const PASS_LIMIT = 3;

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
  /** @internal Children left waiting by the last flush (read by the judgement). */
  waiting: AnnotationChild[] = [];
  /** @internal Linked elements now children of another track, which decides the move. */
  moveOuts: AnnotationChild[] = [];
  protected needsFlush = true;
  protected flushing = false;
  protected judging = false;
  /** Fix 5: the page changed this track during the judgement; it reads, and judges later. */
  protected changedWhileJudged = false;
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
    // "Entry": created with the track and never disconnected; it runs out of the page too.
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
   * A refused move (decision 5): fires `onBeforeRemove` unless `collectRelease` already
   * did, then removes the element's annotation here in one `store.update`; its values.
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
   * @internal Step 1 of a release, before any commit (R7): a drag on the annotation
   * cancels here, so the values returned are its pre-drag edges.
   */
  collectRelease(el: AnnotationChild): Carried | null {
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
    return () => {
      restoreLinks();
      this.moveOuts = moveOuts;
    };
  }

  /** After the taking track's commit: the yielded annotation leaves (new, then old). */
  protected removeTaken(el: AnnotationChild, id: string): void {
    this.releasing.delete(el);
    this.removeIds(new Set([id]));
  }

  /** One commit removing the annotations of elements that moved to other tracks. */
  protected removeMoved(moved: readonly AnnotationChild[], ids: ReadonlySet<string>): void {
    for (const el of moved) this.unlink(el);
    this.moveOuts = this.moveOuts.filter((el) => !moved.includes(el));
    this.removeIds(ids);
  }

  private removeIds(ids: ReadonlySet<string>): void {
    const announce = [...ids].some((id) => this.selection.clearIf(id));
    this.store.update((current) => current.filter((a) => !ids.has(a.id)));
    noteChange();
    if (announce) this.selection.announce();
    this.idsChanged.emit({ renamed: new Map(), removed: ids });
    // An entry or re-key that waited on these ids may go now: flush as the observer would.
    this.needsFlush = true;
    if (this.flushQueued) return;
    this.flushQueued = true;
    queueMicrotask(() => {
      this.flushQueued = false;
      this.flush();
    });
  }

  /** The element's annotation with a text change not flushed yet (R3), for a move. */
  protected peek(el: AnnotationChild): AnnotationData | null {
    const data = this.linkedData(el);
    const lines = data ? this.links.changedLines(el) : null;
    return data && lines ? { ...data, lines } : data;
  }

  protected linkedData(el: Element): AnnotationData | null {
    const id = this.links.idOf(el);
    if (id === undefined) return null;
    return this.store.getAnnotations().find((a) => a.id === id) ?? null;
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
    if (mode === 'judge' && this.judging && changed) this.changedWhileJudged = true;
    const effective: Mode = this.changedWhileJudged ? 'read' : mode;
    if (effective === 'read' && !this.needsFlush && this.waiting.length === 0) return;
    const before = this.moveOuts;
    this.flushing = true;
    try {
      let rekeyLeft = this.flushOnce(effective);
      for (let pass = 1; rekeyLeft && pass < PASS_LIMIT; pass++) {
        rekeyLeft = this.flushOnce(effective);
      }
    } finally {
      this.flushing = false;
    }
    handOffMoves(
      this.self,
      this.moveOuts.filter((el) => !before.includes(el))
    );
  }

  /**
   * One flush, one `store.update`; links and selection are set before the commit.
   * Returns true when a carried entry still asks for another id (R1).
   */
  private flushOnce(mode: Mode): boolean {
    this.needsFlush = false;
    const children = annotationChildren(this.host);
    const childSet = new Set(children);
    const { moveOuts, removals } = splitLeavers(this.self, this.links.map.keys(), childSet);
    // R7: before the list is read, so a drag cancel's write lands before this flush's.
    const removedIds = removals.map((el) => this.links.idOf(el) as string);
    if (removedIds.length > 0) this.beforeRemove.emit(new Set(removedIds));
    const views = childViews(this.host, children);
    // R7 for take-overs: a dry run names them, and their tracks cancel drags now.
    for (const el of this.takeOvers(this.plan(views, moveOuts, mode).links)) {
      linkOwners.get(el)?.collectRelease(el);
    }
    // Fix 6: from here to the commit no other code runs, so it replaces the list it read.
    const before = this.store.getAnnotations();
    const text = this.links.textPatches();
    const current = applyTextPatches(before, text.patches);
    const result = this.plan(views, moveOuts, mode, current);
    const plan = { result, before, current, text, mode };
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
    // R1: a carried entry enters under its carried id; its own id is asked by another pass.
    return views.some(
      (v) => entered.has(v.element) && result.links.get(v.element) !== v.requestedId
    );
  }

  private plan(
    views: ReadonlyArray<ChildView<AnnotationChild>>,
    moveOuts: readonly AnnotationChild[],
    mode: Mode,
    current = applyTextPatches(this.store.getAnnotations(), this.links.textPatches().patches)
  ): Result {
    return reconcile({
      current,
      links: new Map([...this.links.map].filter(([el]) => !moveOuts.includes(el))),
      children: views,
      carried: this.carriedFor(views.map((v) => v.element)),
      detached: this.detached,
      mode,
    });
  }

  /** Elements a plan enters that are linked in another track. */
  private takeOvers(links: ReadonlyMap<AnnotationChild, string>): AnnotationChild[] {
    return [...links.keys()].filter((el) => {
      const from = linkOwners.get(el);
      return this.links.idOf(el) === undefined && from !== undefined && from !== this.self;
    });
  }

  /**
   * Links and selection before the commit, then the commit (fix 8: all put back when it
   * throws, and the next read tries again). Returns what follows the commit.
   */
  private commit(
    plan: Plan,
    removals: readonly AnnotationChild[],
    moveOuts: readonly AnnotationChild[]
  ) {
    const { result, before, current, text, mode } = plan;
    const restoreLinks = this.links.snapshot();
    const selected = this.selection.current;
    const restoreElements = captureElements([...removals, ...result.links.keys()]);
    let yielded: Array<() => void> = [];
    try {
      for (const el of removals) {
        if (mode === 'read') this.stash(el, current, text);
        this.unlink(el);
      }
      const { next, takenFrom, entered } = this.linkEntries(result, moveOuts);
      yielded = takenFrom.map(({ el, from }) => from.yieldLink(el));
      const announce = this.selection.settle(next, result.renamed, result.selectedCarriedIds);
      if (next !== before) {
        this.store.update(() => next);
        noteChange();
      }
      this.links.markSeen(text);
      return { takenFrom, announce, entered };
    } catch (error) {
      restoreLinks();
      this.selection.restore(selected);
      restoreElements();
      for (const restore of yielded) restore();
      this.needsFlush = true;
      throw error;
    }
  }

  /** Values an unlinked child brings: a live annotation elsewhere (a move), else a stash. */
  private carriedFor(children: readonly AnnotationChild[]): Map<AnnotationChild, Carried> {
    const carried = new Map<AnnotationChild, Carried>();
    for (const el of children) {
      if (this.links.idOf(el) !== undefined) continue;
      const from = linkOwners.get(el);
      const data = from && from !== this.self ? from.peek(el) : null;
      const stash = stashOf(el);
      if (data) carried.set(el, { data, wasSelected: false });
      else if (stash) {
        // "Entry", stash: a return to the same track selects again.
        const values = stashValues(el, stash);
        const wasSelected = stash.owner === this.self && values.wasSelected;
        carried.set(el, { data: values.data, wasSelected });
      }
    }
    return carried;
  }

  /** "Entry", stash: a removal a read applies keeps the values until the judgement. */
  private stash(el: AnnotationChild, current: readonly AnnotationData[], text: TextPatches) {
    const id = this.links.idOf(el);
    const data = current.find((a) => a.id === id);
    const seen = text.patches.find((p) => p.el === el)?.text ?? this.links.lastSeen(el) ?? '';
    const wasSelected = this.selection.current === id;
    if (data) keepStash(this.self, el, { data, wasSelected }, seen);
  }

  /** New links; an element taken from another track enters with its values after R7. */
  private linkEntries(result: Result, moveOuts: readonly AnnotationChild[]) {
    let next = result.next;
    const takenFrom: Taken = [];
    const entered: AnnotationChild[] = [];
    for (const [el, id] of result.links) {
      if (this.links.idOf(el) !== undefined) continue;
      entered.push(el);
      const from = linkOwners.get(el);
      const oldId = from && from !== this.self ? from.links.idOf(el) : undefined;
      if (from && oldId !== undefined) {
        const fresh = from.collectRelease(el);
        takenFrom.push({ el, from, id: oldId });
        if (fresh) next = replaceById(next, id, () => ({ ...fresh.data, id }));
      }
      forgetStash(el);
    }
    const kept = moveOuts.map((el) => [el, this.links.idOf(el) as string] as const);
    this.links.replace(new Map([...result.links, ...kept]), entered);
    for (const el of result.links.keys()) linkOwners.set(el, this.self);
    return { next, takenFrom, entered: new Set(entered) };
  }

  /**
   * R13: a detached element still a child here (a reorder) stays detached; one that left
   * is cleared. One refused by another track that entered here is cleared there.
   */
  private settleDetached(children: ReadonlySet<AnnotationChild>, entered: Set<AnnotationChild>) {
    for (const el of entered) {
      const refusedBy = detachedBy.get(el);
      if (refusedBy && refusedBy !== this.self) refusedBy.clearDetached(el);
    }
    for (const el of [...this.detached]) if (!children.has(el)) this.clearDetached(el);
  }

  protected clearDetached(el: AnnotationChild): void {
    this.detached.delete(el);
    if (detachedBy.get(el) === this.self) detachedBy.delete(el);
    this.warnings.forget(el);
    el._setDetached(false);
  }
}
