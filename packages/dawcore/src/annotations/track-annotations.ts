/**
 * The owner of one `<daw-annotation-track>`'s annotations (#983): a core
 * `AnnotationStore`, a life-long `MutationObserver` on the host, the flush that enters
 * its `<daw-annotation>` children, the end-of-task judgement, the removal stash, the
 * element links, moves between tracks, the selection and `daw-annotation-update`.
 * Internal: not exported from the package. Section names in comments are those of
 * `docs/specs/2026-12-01-annotation-store-design.md`.
 */
import { createAnnotationStore } from '@waveform-playlist/core';
import type { AnnotationData, AnnotationStore } from '@waveform-playlist/core';
import { reconcile } from './reconcile';
import type { Carried, ReconcileResult } from './reconcile';
import { annotationChildren, childViews, summarizeRecords } from './track-records';
import { RefusalWarnings } from './track-records';
import type { AnnotationChild } from './track-records';
import { applyRequest, frozenList, replaceById, sortByStart } from './track-patch';
import type { AnnotationRequest } from './track-patch';
import { Listeners, UpdateDispatcher } from './track-events';
import { TrackLinks } from './track-links';
import { TrackSelection } from './track-selection';
import { hostOwnerOfChild, hostOwners, linkOwners } from './track-registry';
import { dropStashes, forgetStash, keepStash, stashOf, stashedElements } from './track-registry';
import { splitLeavers, waitingStash } from './track-registry';

export type { AnnotationChild } from './track-records';
export type { AnnotationRequest } from './track-patch';
export { ownerForHost, ownerOf } from './track-registry';

export type AnnotationLinkState = 'pending' | 'live' | 'detached';

type Mode = 'read' | 'judge';
type Result = ReconcileResult<AnnotationChild>;
type IdsChange = { renamed: ReadonlyMap<string, string>; removed: ReadonlySet<string> };

/** "Entry": childList, text and `id` changes anywhere under the host. */
const OBSERVED: MutationObserverInit = {
  childList: true,
  characterData: true,
  attributes: true,
  attributeFilter: ['id'],
  subtree: true,
};

export class TrackAnnotations {
  /** No `beforeChange`: the page cannot write it, and every write is valid by construction. */
  private readonly store: AnnotationStore = createAnnotationStore([]);
  private readonly observer: MutationObserver;
  private readonly links = new TrackLinks();
  private readonly selection: TrackSelection;
  private readonly beforeRemove = new Listeners<ReadonlySet<string>>();
  private readonly idsChanged = new Listeners<IdsChange>();
  private readonly detached = new Set<AnnotationChild>();
  private readonly warnings: RefusalWarnings;
  /** Elements whose release already told `onBeforeRemove` (a take-over in progress). */
  private readonly releasing = new Set<Element>();
  private waiting: AnnotationChild[] = [];
  /** Linked elements that are now children of another track, which decides the move. */
  private moveOuts: AnnotationChild[] = [];
  private needsFlush = true;
  private flushing = false;
  private judging = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private viewSource: readonly AnnotationData[] | null = null;
  private viewList: readonly AnnotationData[] = [];

  /** "Reading": the page's view, a frozen array of frozen items, the same until a change. */
  readonly view: Pick<AnnotationStore, 'getAnnotations' | 'subscribe'> = {
    getAnnotations: () => this.frozenView(),
    subscribe: (listener) => this.store.subscribe(listener),
  };

  constructor(private readonly host: HTMLElement) {
    hostOwners.set(host, this);
    const read = () => this.store.getAnnotations();
    this.selection = new TrackSelection(host, read);
    this.warnings = new RefusalWarnings(host);
    const updates = new UpdateDispatcher(read, (id) => this.links.elementFor(id));
    this.store.subscribe(() => updates.schedule());
    // "Entry": created with the track and never disconnected; it runs out of the page too.
    this.observer = new MutationObserver((records) => {
      this.intake(records);
      this.flush();
    });
    this.observer.observe(host, OBSERVED);
  }

  // --- Reads ---

  /** Read flush: applies, refuses nothing; schedules the judgement when something waits. */
  flush(): void {
    this.runFlush('read');
  }

  /** Flush, then the list sorted by start (the store's frozen array). */
  list(): readonly AnnotationData[] {
    this.flush();
    return this.store.getAnnotations();
  }

  stateOf(el: Element): AnnotationLinkState {
    this.flushAround(el);
    if (linkOwners.has(el) || waitingStash(el)) return 'live';
    return hostOwnerOfChild(el)?.detached.has(el as AnnotationChild) ? 'detached' : 'pending';
  }

  /** Flush; the linked annotation (or stashed values while a move waits), else null. */
  liveData(el: Element): AnnotationData | null {
    this.flushAround(el);
    const owner = linkOwners.get(el);
    if (owner) return owner.linkedData(el);
    return waitingStash(el)?.carried.data ?? null;
  }

  subscribe(listener: () => void): () => void {
    return this.store.subscribe(listener);
  }

  /** Called synchronously before ids leave this store (removal, move-out): a drag cancels here. */
  onBeforeRemove(listener: (ids: ReadonlySet<string>) => void): () => void {
    return this.beforeRemove.add(listener);
  }

  /** Called after a flush that renamed or removed ids (holders: selection, drag, list edit). */
  onIdsChanged(listener: (change: IdsChange) => void): () => void {
    return this.idsChanged.add(listener);
  }

  get selectedId(): string | null {
    this.flush();
    return this.selection.current;
  }

  set selectedId(value: string | null) {
    this.selection.select(value, this.list());
  }

  // --- Writes ---

  /** A page request on a live element (synchronous, does NOT flush). No-op otherwise. */
  request(el: Element, change: AnnotationRequest): void {
    const id = linkOwners.get(el) === this ? this.links.idOf(el) : undefined;
    if (id !== undefined) {
      this.store.update((current) => replaceById(current, id, (a) => applyRequest(a, change)));
      return;
    }
    const stash = waitingStash(el);
    if (stash?.owner === this) {
      keepStash(this, el, { ...stash.carried, data: applyRequest(stash.carried.data, change) });
    }
  }

  /** Library write: flushes first, then one `store.update`; `fn` must use only `current`. */
  write(fn: (current: readonly AnnotationData[]) => readonly AnnotationData[]): void {
    this.flush();
    this.store.update((current) => {
      const next = fn(current);
      return next === current ? current : sortByStart(next);
    });
  }

  // --- Moves ("Moves", "Entry") ---

  /** Synchronous move take-over (element connected into this track while live elsewhere). */
  takeOver(el: Element): void {
    const from = linkOwners.get(el);
    if (from && from !== this) from.flush();
    this.needsFlush = true;
    this.flush();
  }

  /**
   * Called by the taking owner (after its own commit, so the commit order is new then
   * old): fires `onBeforeRemove` unless `prepareRelease` already did, then removes the
   * element's annotation here in one `store.update`, and returns its values.
   */
  releaseTo(el: Element): Carried | null {
    const child = el as AnnotationChild;
    const values = this.prepareRelease(child);
    const id = this.links.idOf(child);
    this.releasing.delete(child);
    if (!values || id === undefined) return null;
    this.unlink(child);
    this.moveOuts = this.moveOuts.filter((e) => e !== child);
    const announce = this.selection.clearIf(id);
    this.store.update((current) => current.filter((a) => a.id !== id));
    if (announce) this.selection.announce();
    this.idsChanged.emit({ renamed: new Map(), removed: new Set([id]) });
    return values;
  }

  /**
   * Step 1 of a release, called by the taking owner before its commit (R7): a drag on
   * the annotation cancels here, so the values returned are its pre-drag edges.
   */
  private prepareRelease(el: AnnotationChild): Carried | null {
    const id = this.links.idOf(el);
    if (id === undefined) return null;
    if (!this.releasing.has(el)) {
      this.releasing.add(el);
      this.beforeRemove.emit(new Set([id]));
    }
    const data = this.peek(el);
    return data ? { data, wasSelected: this.selection.current === id } : null;
  }

  /** The element's annotation with a text change not flushed yet (R3), for a move. */
  private peek(el: AnnotationChild): AnnotationData | null {
    const data = this.linkedData(el);
    const lines = data ? this.links.changedLines(el) : null;
    return data && lines ? { ...data, lines } : data;
  }

  private linkedData(el: Element): AnnotationData | null {
    const id = this.links.idOf(el);
    if (id === undefined) return null;
    return this.store.getAnnotations().find((a) => a.id === id) ?? null;
  }

  private unlink(el: AnnotationChild): void {
    this.links.unlink(el);
    if (linkOwners.get(el) === this) linkOwners.delete(el);
  }

  // --- The flush ("The flush", "What the observer reports") ---

  /** An element read flushes the track it is linked to and the one it is a child of. */
  private flushAround(el: Element): void {
    this.flush();
    linkOwners.get(el)?.flush();
    hostOwnerOfChild(el)?.flush();
  }

  private intake(records: readonly MutationRecord[]): void {
    if (records.length === 0) return;
    const summary = summarizeRecords(this.host, records);
    if (summary.relevant) this.needsFlush = true;
    for (const child of summary.textChanged) {
      const owner = linkOwners.get(child) ?? this;
      owner.links.noteText(child);
      owner.needsFlush = true;
    }
    for (const node of summary.removed) {
      if (this.detached.has(node as AnnotationChild)) this.clearDetached(node as AnnotationChild);
    }
  }

  private runFlush(mode: Mode): void {
    // A read during a flush (a subscriber of the commit) sees the committed list.
    if (this.flushing) return;
    this.intake(this.observer.takeRecords());
    const idle = !this.needsFlush && this.waiting.length === 0 && this.moveOuts.length === 0;
    if (mode === 'read' && idle) return;
    this.flushing = true;
    let moveOuts: AnnotationChild[] = [];
    try {
      moveOuts = this.flushOnce(mode);
    } finally {
      this.flushing = false;
    }
    // "Entry": a move is decided by the track the element is in now.
    for (const el of moveOuts) hostOwnerOfChild(el)?.flush();
  }

  /** One flush, one `store.update`; links and selection are set before the commit. */
  private flushOnce(mode: Mode): AnnotationChild[] {
    this.needsFlush = false;
    const children = annotationChildren(this.host);
    const childSet = new Set(children);
    const { moveOuts, removals } = splitLeavers(this, this.links.map.keys(), childSet);
    // R7: before the list is read, so a drag cancel's write lands before this flush's.
    const removedIds = removals.map((el) => this.links.idOf(el) as string);
    if (removedIds.length > 0) this.beforeRemove.emit(new Set(removedIds));
    const before = this.store.getAnnotations();
    const current = this.links.applyTextChanges(before);
    const result = reconcile({
      current,
      links: new Map([...this.links.map].filter(([el]) => !moveOuts.includes(el))),
      children: childViews(this.host, children),
      carried: this.carriedFor(children),
      detached: this.detached,
      mode,
    });
    for (const el of removals) {
      if (mode === 'read') this.stash(el, current);
      this.unlink(el);
    }
    const { next, takenFrom } = this.linkEntries(result, moveOuts);
    const announce = this.selection.settle(next, result.renamed, result.selectedCarriedIds);
    if (next !== before) this.store.update(() => next);
    for (const [el, from] of takenFrom) from.releaseTo(el);
    if (mode === 'judge') this.judgeRefusals(result);
    if (announce) this.selection.announce();
    if (result.renamed.size > 0 || result.removed.size > 0) {
      this.idsChanged.emit({ renamed: result.renamed, removed: result.removed });
    }
    this.waiting = result.waiting;
    this.moveOuts = moveOuts;
    if (mode === 'read' && this.unsettled(result)) this.scheduleJudgement();
    return moveOuts;
  }

  /** Values an unlinked child brings: a live annotation elsewhere (a move), else a stash. */
  private carriedFor(children: readonly AnnotationChild[]): Map<AnnotationChild, Carried> {
    const carried = new Map<AnnotationChild, Carried>();
    for (const el of children) {
      if (this.links.idOf(el) !== undefined) continue;
      const from = linkOwners.get(el);
      const data = from && from !== this ? from.peek(el) : null;
      const stash = stashOf(el);
      if (data) carried.set(el, { data, wasSelected: false });
      else if (stash) {
        // "Entry", stash: a return to the same track selects again.
        const wasSelected = stash.owner === this && stash.carried.wasSelected;
        carried.set(el, { data: stash.carried.data, wasSelected });
      }
    }
    return carried;
  }

  /** "Entry", stash: a removal a read applies keeps the values until the judgement. */
  private stash(el: AnnotationChild, current: readonly AnnotationData[]): void {
    const id = this.links.idOf(el);
    const data = current.find((a) => a.id === id);
    if (data) keepStash(this, el, { data, wasSelected: this.selection.current === id });
  }

  /** New links; an element taken from another track enters with its values after R7. */
  private linkEntries(result: Result, moveOuts: readonly AnnotationChild[]) {
    let next = result.next;
    const takenFrom: Array<[AnnotationChild, TrackAnnotations]> = [];
    const entered: AnnotationChild[] = [];
    for (const [el, id] of result.links) {
      if (this.links.idOf(el) !== undefined) continue;
      entered.push(el);
      const from = linkOwners.get(el);
      if (from && from !== this) {
        const fresh = from.prepareRelease(el);
        if (fresh) next = replaceById(next, id, () => ({ ...fresh.data, id }));
        takenFrom.push([el, from]);
      }
      forgetStash(el);
    }
    const kept = moveOuts.map((el) => [el, this.links.idOf(el) as string] as const);
    this.links.replace(new Map([...result.links, ...kept]), entered);
    for (const el of result.links.keys()) linkOwners.set(el, this);
    return { next, takenFrom };
  }

  private clearDetached(el: AnnotationChild): void {
    this.detached.delete(el);
    this.warnings.forget(el);
    el._setDetached(false);
  }

  // --- The judgement ("Entry", a refusal is final only at the end of the task) ---

  private unsettled(result: Result): boolean {
    const stashed = stashedElements(this).length > 0;
    const asked = result.refusedRekeys.length > 0;
    return stashed || asked || this.waiting.length > 0 || this.moveOuts.length > 0;
  }

  private scheduleJudgement(): void {
    if (this.judging || this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.judge();
    }, 0);
  }

  private judge(): void {
    if (this.judging) return;
    this.judging = true;
    try {
      if (this.timer !== null) clearTimeout(this.timer);
      this.timer = null;
      this.flush();
      // The tracks where this track's elements wait decide first, so no annotation of
      // this store is left unlinked when its re-keys are judged (ledger, note for T5).
      for (const el of [...this.moveOuts, ...stashedElements(this)]) {
        const other = hostOwnerOfChild(el);
        if (other && other !== this) other.judge();
      }
      this.runFlush('judge');
      dropStashes(this);
    } finally {
      this.judging = false;
    }
    // Children the parser may still be filling, or a move another track left waiting.
    if (this.waiting.length > 0 || this.moveOuts.length > 0) this.scheduleJudgement();
  }

  /** Detach and warn for refused entries (decision 5: a refused move drops the annotation). */
  private judgeRefusals(result: Result): void {
    for (const { element, id, heldBy } of result.refused) {
      this.detached.add(element);
      element._setDetached(true);
      this.warnings.entry(element, id, heldBy);
      const from = linkOwners.get(element);
      if (from && from !== this) from.releaseTo(element);
      forgetStash(element);
    }
    for (const { element, wanted, heldBy } of result.refusedRekeys) {
      this.warnings.rekey(element, this.links.idOf(element) ?? '', wanted, heldBy);
    }
  }

  private frozenView(): readonly AnnotationData[] {
    const list = this.list();
    if (list !== this.viewSource) {
      this.viewSource = list;
      this.viewList = frozenList(list);
    }
    return this.viewList;
  }
}
