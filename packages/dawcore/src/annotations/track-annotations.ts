/**
 * The owner of one `<daw-annotation-track>`'s annotations (#983): a core
 * `AnnotationStore`, a life-long `MutationObserver` on the host, the flush that enters
 * its `<daw-annotation>` children (track-flush.ts), the removal stash, the element links,
 * moves between tracks, the selection, `daw-annotation-update` and the hooks of the
 * end-of-task judgement (track-judgement.ts). Internal: not exported from the package.
 * The design: `packages/dawcore/notes/elements.md`, "Element Types", the entry "The
 * track owns its annotations".
 */
import {
  annotationEntryProblem,
  annotationProblemMessage,
  isTickBasedAnnotation,
  updateAnnotationsIfValid,
} from '@waveform-playlist/core';
import type { AnnotationData, AnnotationProblem, AnnotationStore } from '@waveform-playlist/core';
import type { Carried } from './reconcile';
import { mayStillBeParsing } from './parsing';
import type { AnnotationChild } from './track-records';
import { applyRequest, applyRequests, applyRequestsInTurn } from './track-patch';
import { frozenList, listProblem } from './track-patch';
import type { AnnotationRequest, PendingRequest } from './track-patch';
import { Listeners, UpdateDispatcher } from './track-events';
import { TrackFlush } from './track-flush';
import type { IdsChange, Result } from './track-flush';
import { changedDuringJudgement, registerJudgementPort, runJudgement } from './track-judgement';
import {
  changeStash,
  detachedBy,
  dropStashes,
  forgetStash,
  hostOwnerOfChild,
} from './track-registry';
import { hostOwners, keepStash, noteChange } from './track-registry';
import { linkOwners, stashOf, stashValues, stashedElements, waitingStash } from './track-registry';

export type { AnnotationChild } from './track-records';
export type { AnnotationRequest } from './track-patch';
export { ownerForHost, ownerOf } from './track-registry';

/**
 * The owner of a `<daw-annotation-track>`, made with the element. The element keeps it
 * private (it is not in the package's declarations); the editor's controller, the drag
 * and the list reach it here. Throws for an element that has none (not upgraded).
 */
export function trackOwner(track: Element): TrackAnnotations {
  const owner = hostOwners.get(track);
  if (!owner) throw new Error('[dawcore] <daw-annotation-track> is not upgraded: no annotations');
  return owner;
}

/** The warning for a library write the rules of a list refuse (#960). */
export function warnRefusedWrite(problem: AnnotationProblem): void {
  console.warn('[dawcore] ' + annotationProblemMessage(problem) + ' The change is refused.');
}
/**
 * A page set on an element that is in no track and waits with a removal stash:
 * the stash takes it too, so the element enters again with what the page holds
 * (its declaration took the set as well).
 */
export function requestOnStash(el: Element, change: AnnotationRequest): void {
  const stash = stashOf(el);
  if (!stash) return;
  changeStash(el, stash, (data) => applyRequest(data, change));
}

/** Elements already warned that their seconds follow their ticks in an editor. */
const warnedDerivedSeconds = new WeakSet<Element>();

/** A track an editor draws: there a tick-based annotation's seconds follow its ticks. */
interface DrawnTrack extends HTMLElement {
  _isDrawnByEditor?: boolean;
}

/**
 * When pending sets are judged: a read or the microtask lands what fits and keeps
 * the rest waiting; the end-of-task judgement and a library write refuse what still
 * breaks a rule (a write also lands a leaving element's sets here, under it).
 */
type PendingMode = 'read' | 'judge' | 'write';

export class TrackAnnotations extends TrackFlush {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private viewSource: readonly AnnotationData[] | null = null;
  private viewList: readonly AnnotationData[] = [];
  /** The page's number sets on live elements since the last flush, merged per element. */
  private readonly pendingRequests = new Map<Element, AnnotationRequest>();

  private readonly edited = new Listeners<readonly AnnotationData[]>();

  /** The page's view, a frozen array of frozen items, the same until a change.
   *  Its listener gets no argument: the store's `{ renamed }` is always empty
   *  here (a rename is an element whose id changes). */
  readonly view: Pick<AnnotationStore, 'getAnnotations'> & {
    subscribe(listener: () => void): () => void;
  } = {
    getAnnotations: () => this.frozenView(),
    subscribe: (listener) => this.store.subscribe(() => listener()),
  };

  constructor(host: HTMLElement) {
    super(host);
    hostOwners.set(host, this);
    const updates = new UpdateDispatcher(
      () => this.store.getAnnotations(),
      (id) => this.links.elementFor(id)
    );
    this.store.subscribe(() => updates.schedule());
    registerJudgementPort(this, {
      begin: () => this.beginJudging(),
      judgeFlush: () => {
        this.runFlush('judge');
        this.applyPendingRequests('judge');
      },
      end: () => this.endJudging(),
      related: () => this.related(),
      blockedMoves: (judged) => this.blockedMoves(judged),
      collectRelease: (el) => this.collectRelease(el),
      handOff: (moves) => this.handOff(moves),
    });
  }

  protected get self(): TrackAnnotations {
    return this;
  }

  /** The `<daw-annotation-track>` this owner belongs to. */
  get trackElement(): HTMLElement {
    return this.host;
  }

  /** The linked annotation with the page's pending requests on it: what the element
   *  reads and a set builds on (a move carries the stored values, `peek`). */
  protected override linkedData(el: Element): AnnotationData | null {
    const data = super.linkedData(el);
    const pending = this.pendingRequests.get(el);
    return data && pending ? applyRequest(data, pending) : data;
  }

  /** Read flush, then the page's pending number sets on live elements that fit. */
  override flush(): void {
    super.flush();
    this.applyPendingRequests();
  }

  // --- Reads ---

  /** Flush, then the list in time order (`compareAnnotationOrder`; the store's
   *  frozen array). */
  list(): readonly AnnotationData[] {
    this.flush();
    return this.store.getAnnotations();
  }

  /** Flush; the linked annotation (or stashed values while a move waits), else null. */
  liveData(el: Element): AnnotationData | null {
    this.flushAround(el);
    const owner = linkOwners.get(el);
    if (owner) return owner.linkedData(el);
    const stash = waitingStash(el);
    return stash ? stashValues(el, stash).data : null;
  }

  /** An element read flushes the track it is linked to and the one it is a child of. */
  private flushAround(el: Element): void {
    this.flush();
    linkOwners.get(el)?.flush();
    hostOwnerOfChild(el)?.flush();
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

  /**
   * Called, with the list, after a write of the store that is no flush of the markup: the
   * page's sets on the elements, a boundary key, a drag's own move. Not the
   * tempo sweep: it changes no tick, and it can write before a rename is told. A drag
   * sees here that the times of its annotation were changed (#1099); an
   * element that left or was renamed is told by the two hooks above.
   */
  onEdited(listener: (list: readonly AnnotationData[]) => void): () => void {
    return this.edited.add(listener);
  }

  get selectedId(): string | null {
    this.flush();
    return this.selection.current;
  }

  set selectedId(value: string | null) {
    this.selection.select(value, this.list());
  }

  /** The selected id, else the last one selected (the widgets' Tab stop, #723). */
  get lastSelectedId(): string | null {
    this.flush();
    return this.selection.lastSelected;
  }

  /** The widgets' Tab stop memory (`TrackSelection.remembered`), read without a flush. */
  get tabStopMemory(): string | null {
    return this.selection.remembered;
  }

  /** The Tab stop memory before the change the track is reporting now, read from its `onIdsChanged`. */
  get tabStopMemoryBeforeChange(): string | null {
    return this.selection.rememberedBeforeChange;
  }

  /** The widgets' Tab stop memory is set, the selection unchanged (`TrackSelection.rememberTabStop`). */
  rememberTabStop(id: string | null): void {
    this.selection.rememberTabStop(id);
  }

  /**
   * The values a request on `el` would change here, read WITHOUT a flush (a number set
   * does not flush): the linked annotation, or the stash it waits with.
   */
  requestTarget(el: Element): AnnotationData | null {
    if (linkOwners.get(el) === this) return this.linkedData(el);
    const stash = waitingStash(el);
    return stash?.owner === this ? stashValues(el, stash).data : null;
  }

  // --- Writes ---

  /**
   * A `<daw-annotation>` child connected: an upgrade gives the observer no record, so
   * a flush is marked due (a read in this task sees the child) and runs in a microtask.
   */
  childConnected(): void {
    this.queueFlush();
  }

  /**
   * A page request on a live element: kept with the element's other requests and
   * landed at the next flush (a read, or the microtask) when it fits, with every
   * other element's requests, after that flush's renames, removals and entries;
   * one that does not fit waits, and only the end-of-task judgement refuses it. A
   * framework that reuses nodes rewrites them one property at a time, through
   * states that break the rules; only what the page holds at the end counts. On an element that waits with a stash here,
   * it changes the stash. No-op otherwise.
   */
  request(el: Element, change: AnnotationRequest): void {
    if (linkOwners.get(el) === this && this.links.idOf(el) !== undefined) {
      this.pendingRequests.set(el, { ...this.pendingRequests.get(el), ...change });
      this.queueFlush();
      return;
    }
    const stash = waitingStash(el);
    if (stash?.owner === this) {
      changeStash(el, stash, (data) => applyRequest(data, change));
    }
  }

  /**
   * The pending requests (#960): all at once when the list they give follows
   * the rules; otherwise one element at a time in document order, each judged
   * against the list as it stands. A refused one waits (mode `read`: a read or
   * the microtask, and the judgement is scheduled), or changes nothing and warns
   * (mode `judge`, the end of the task, and `write`, before a library write).
   * A request whose element is on its way into another track stays pending until
   * that track takes the element over and the request with it (`releasePending`),
   * judged there as a set; one whose element left into its removal stash changes the stash
   * (judged when it enters again).
   */
  private applyPendingRequests(mode: PendingMode = 'read'): void {
    if ((this.flushing && mode !== 'write') || this.pendingRequests.size === 0) return;
    const order = new Map(Array.from(this.host.children, (child, i) => [child as Element, i]));
    const rank = (el: Element) => order.get(el) ?? Number.MAX_SAFE_INTEGER;
    const entries = [...this.pendingRequests].sort(([a], [b]) => rank(a) - rank(b));
    this.pendingRequests.clear();
    const final = mode !== 'read';
    const requests: PendingRequest[] = [];
    const elementOf = new Map<string, Element>();
    const keep = (el: Element, change: AnnotationRequest) => {
      this.pendingRequests.set(el, change);
    };
    for (const [el, change] of entries) {
      const id = linkOwners.get(el) === this ? this.links.idOf(el) : undefined;
      // Still linked here but no longer a child: it is on its way into another track,
      // which takes the request over (`releasePending`) and judges it there as a set.
      // A write in its release (a drag's put-back) is put over it here instead.
      const leaving = id !== undefined && el.parentElement !== this.host;
      if (leaving && !(mode === 'write' && this.releasing.has(el as AnnotationChild))) {
        keep(el, change);
      } else if (id === undefined && this.waiting.includes(el as AnnotationChild)) {
        keep(el, change); // waits to enter here (a judgement's move): a set after the entry
      } else if (id === undefined) this.stashRequest(el, change);
      else {
        const judged = this.withoutDerivedSeconds(el, id, change, final);
        if (judged === null) keep(el, change);
        else {
          requests.push({ id, change: judged });
          elementOf.set(id, el);
        }
      }
    }
    if (requests.length > 0)
      this.landRequests(requests, final, (id) => {
        const el = elementOf.get(id);
        const original = el ? entries.find(([e]) => e === el)?.[1] : undefined;
        if (el && original) keep(el, original);
      });
    // What does not fit yet waits for the end of the task (a later microtask of the
    // same task may still make room); the judgement refuses what still breaks a rule.
    if (this.pendingRequests.size > 0 && !final) this.scheduleJudgement();
  }

  /**
   * The requests all at once when the list they give follows the rules; otherwise
   * one at a time (`applyRequestsInTurn`). A refused one is handed to `wait` until
   * the end of the task, or, when `final`, changes nothing and warns.
   */
  private landRequests(
    requests: readonly PendingRequest[],
    final: boolean,
    wait: (id: string) => void
  ): void {
    const judge = (list: readonly AnnotationData[], asked: readonly PendingRequest[]) => {
      const whole = applyRequests(list, asked);
      return listProblem(whole) ? applyRequestsInTurn(list, asked) : { next: whole, refused: [] };
    };
    const current = this.store.getAnnotations();
    const landed = judge(current, requests);
    let { refused } = landed;
    let isChanged = this.commitRequests(landed.next, current);
    // What fits only without a drag's unreleased moves is the page's all the same.
    const unmoved = final && refused.length > 0 ? this.unmoved() : null;
    if (unmoved && this.unreleased) {
      const left = new Set(refused.map(({ id }) => id));
      const without = judge(
        unmoved,
        requests.filter(({ id }) => left.has(id))
      );
      if (without.next !== unmoved) {
        const { list, undo } = this.unreleased.onto(
          this.store.getAnnotations(),
          unmoved,
          without.next
        );
        if (this.commitRequests(list, this.store.getAnnotations())) isChanged = true;
        else undo();
      }
      refused = without.refused;
    }
    for (const { id, problem } of refused) {
      if (!final) wait(id);
      else {
        console.warn(
          '[dawcore] daw-annotation "' +
            id +
            '": ' +
            annotationProblemMessage(problem) +
            ' The change is refused.'
        );
      }
    }
    // Last: a listener (a drag that ends) writes the store itself.
    if (isChanged) this.edited.emit(this.store.getAnnotations());
  }

  private commitRequests(
    next: readonly AnnotationData[],
    current: readonly AnnotationData[]
  ): boolean {
    if (next === current || updateAnnotationsIfValid(this.store, () => next) !== null) return false;
    noteChange();
    return true;
  }

  /**
   * A pending request whose element is no longer linked here. One that moved into
   * another track took its pending sets with it (`linkedData`), so only a removal
   * stash this track keeps takes the request.
   */
  private stashRequest(el: Element, change: AnnotationRequest): void {
    if (stashOf(el)?.owner === this) requestOnStash(el, change);
  }

  /**
   * In an editor the seconds of a tick-based annotation follow its ticks: the
   * request's `start`/`end` are dropped, with one warning per element, when the
   * annotation is tick-based once the whole request is applied, judged at the end
   * of the task (`final`), so the order of the element's sets does not matter;
   * before it, null: the request waits.
   */
  private withoutDerivedSeconds(
    el: Element,
    id: string,
    change: AnnotationRequest,
    final: boolean
  ): AnnotationRequest | null {
    if (change.start === undefined && change.end === undefined) return change;
    if ((this.host as DrawnTrack)._isDrawnByEditor !== true) return change;
    const held = this.store.getAnnotations().find((a) => a.id === id);
    if (!held || !isTickBasedAnnotation(applyRequest(held, change))) return change;
    // Before the end of the task a later set (a tick set to null) may still make the
    // seconds the annotation's own: the whole request waits.
    if (!final) return null;
    if (!warnedDerivedSeconds.has(el)) {
      warnedDerivedSeconds.add(el);
      console.warn(
        '[dawcore] daw-annotation "' +
          id +
          '": start/end of a tick-based annotation are derived from start-tick/end-tick in an editor — set startTick/endTick'
      );
    }
    const ticks: AnnotationRequest = { ...change };
    delete ticks.start;
    delete ticks.end;
    return ticks;
  }

  /**
   * Library write: flushes first, then one `store.update`; `fn` must use only
   * `current`. A list that breaks a rule of a list (#960; an edge dragged over
   * an annotation the page added during the drag) changes nothing, and
   * `onRefused` gets the rule broken (by default a console warning). Returns
   * that rule, or null when the write landed (or changed nothing).
   */
  write(
    fn: (current: readonly AnnotationData[]) => readonly AnnotationData[],
    onRefused: (problem: AnnotationProblem) => void = warnRefusedWrite,
    { userEdit = true }: { userEdit?: boolean } = {}
  ): AnnotationProblem | null {
    this.flush();
    // Before a user's edit every pending set is judged for good, also inside a flush
    // (a drag cancelled by a removal or a rename) and on an element on its way into
    // another track (a cancel in the release of a move): the edit lands last, as
    // after an Escape. A write that is not an edit (the tempo sweep) lands over what
    // the flush let in and leaves the rest waiting for the end of the task.
    if (userEdit) this.applyPendingRequests('write');
    const problem = updateAnnotationsIfValid(this.store, fn);
    if (problem) onRefused(problem);
    else if (userEdit) this.edited.emit(this.store.getAnnotations());
    return problem;
  }

  /**
   * A move carries the stored values; the page's pending sets go to the track the
   * element went to as sets of their own there, judged as sets: one that breaks a
   * rule there is refused alone, and the annotation enters.
   */
  protected override releasePending(el: AnnotationChild): () => void {
    const pending = this.pendingRequests.get(el);
    if (!pending) return () => {};
    this.pendingRequests.delete(el);
    const to = hostOwnerOfChild(el);
    const undo = to && to !== this ? to.adoptRequest(el, pending) : null;
    return () => {
      undo?.();
      this.pendingRequests.set(el, pending);
    };
  }

  /**
   * At the end of the task (the judgement), a moved element whose stored values
   * break a rule here enters with its pending sets in the old track when those make
   * it fit: the page's state at the end of the task decides. The sets are then
   * handed over as usual and change nothing more.
   */
  protected override entryValues(
    el: AnnotationChild,
    data: AnnotationData,
    from: TrackAnnotations
  ): AnnotationData {
    const pending = from.pendingRequests.get(el);
    if (!pending) return data;
    const others = this.store.getAnnotations().filter((a) => a.id !== data.id);
    if (annotationEntryProblem(others, data) === null) return data;
    const withSets = applyRequest(data, pending);
    return annotationEntryProblem(others, withSets) === null ? withSets : data;
  }

  /** Sets handed over by a move (the element is not linked here yet, so it has none here). */
  private adoptRequest(el: Element, change: AnnotationRequest): () => void {
    this.pendingRequests.set(el, change);
    this.queueFlush();
    return () => {
      this.pendingRequests.delete(el);
    };
  }

  /** Synchronous move take-over (element connected into this track while live elsewhere). */
  takeOver(el: Element): void {
    const from = linkOwners.get(el);
    if (from && from !== this) from.flush();
    this.needsFlush = true;
    this.flush();
  }

  // --- The judgement's hooks (the rounds are track-judgement.ts) ---

  protected scheduleJudgement(): void {
    if (this.judging || this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      runJudgement(this);
    }, 0);
  }

  /** The judgement starts: no timer of its own, and a read flush first. */
  private beginJudging(): void {
    this.judging = true;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.needsFlush = true;
    this.flush();
  }

  /** The judgement ends: the stash goes, except values an element still waits with. */
  private endJudging(): void {
    dropStashes(
      this,
      (el) => hostOwnerOfChild(el)?.waiting.includes(el as AnnotationChild) ?? false
    );
    this.judging = false;
    const changed = changedDuringJudgement(this);
    // A set made during the judgement queued its own flush, which schedules the next.
    if (changed || this.waiting.length > 0 || this.moveOuts.length > 0) this.scheduleJudgement();
  }

  /** Tracks this one's judgement involves: where its moves and stashes wait, and back. */
  private related(): TrackAnnotations[] {
    const owners = new Set<TrackAnnotations>();
    const add = (owner: TrackAnnotations | undefined) => {
      if (owner && owner !== this) owners.add(owner);
    };
    for (const el of [...this.moveOuts, ...stashedElements(this)]) add(hostOwnerOfChild(el));
    for (const el of this.waiting) {
      add(linkOwners.get(el));
      add(stashOf(el)?.owner);
    }
    return [...owners];
  }

  /** Moves still waiting in a judged track for a reason other than parsing. */
  private blockedMoves(judged: ReadonlySet<TrackAnnotations>): AnnotationChild[] {
    return this.moveOuts.filter((el) => {
      const to = hostOwnerOfChild(el);
      if (!to || !judged.has(to) || changedDuringJudgement(to)) return false;
      return to.waiting.includes(el) && !mayStillBeParsing(to.host, el);
    });
  }

  /** Moves the judgement hands off (a swap completes); their values wait in this track's stash. */
  private handOff(moves: ReadonlyArray<{ el: AnnotationChild; carried: Carried | null }>): void {
    const ids = new Set<string>();
    const moved: AnnotationChild[] = [];
    for (const { el, carried } of moves) {
      const id = this.links.idOf(el);
      // A subscriber of an earlier hand-off may have moved it again: only a move-out goes.
      const to = hostOwnerOfChild(el);
      if (id === undefined || !carried || !to || to === this) continue;
      keepStash(this, el, carried, el.textContent ?? '');
      ids.add(id);
      moved.push(el);
    }
    if (moved.length > 0) this.removeMoved(moved, ids);
  }

  protected unsettled(result: Result): boolean {
    const stashed = stashedElements(this).length > 0;
    const asked = result.refusedRekeys.length > 0;
    return stashed || asked || this.waiting.length > 0 || this.moveOuts.length > 0;
  }

  /** Detach and warn for refused entries (a refused move also drops the annotation). */
  protected judgeRefusals(result: Result): void {
    for (const { element, id, reason } of result.refused) {
      // One refusing track at a time: an earlier refuser forgets the element.
      const previous = detachedBy.get(element);
      if (previous && previous !== this) previous.clearDetached(element);
      this.detached.add(element);
      detachedBy.set(element, this);
      element._setDetached(true);
      this.warnings.entry(element, id, reason);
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
