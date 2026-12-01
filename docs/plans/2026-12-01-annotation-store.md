# Annotation Store Ownership Implementation Plan (#983)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each `<daw-annotation-track>` owns its annotations in a core `AnnotationStore`; `<daw-annotation>` elements become the page's declaration, the library never writes their attributes or text, and live values are read from the store.

**Architecture:** One internal class per track (`TrackAnnotations`) owns the store, a life-long `MutationObserver` over the track, the flush (one `store.update` per flush, built by a pure reconcile function), the end-of-task judgement on a timer, the removal stash, the element links and the outbound events. The elements, the editor's controller and drag handler, and `<daw-annotation-list>` read from it and write through it. Pure functions (reconcile, the parsing test, the event diff, the drag merge) carry the hard rules and are unit-tested alone.

**Tech Stack:** TypeScript, Lit 3, vitest + happy-dom 21 (`packages/dawcore`), Playwright (Chromium) for e2e, core's `createAnnotationStore`.

**Spec:** `docs/specs/2026-12-01-annotation-store-design.md` (read it in full first; every "maintainer" line is a decision, every "My call" is decided too). Section names below refer to it.

## Global Constraints

- The library writes no attribute, no text and no `style` on any `<daw-annotation>` or `<daw-annotation-track>` (#976).
- The page changes annotations through the elements only; `track.annotationStore` is `Pick<AnnotationStore, 'getAnnotations' | 'subscribe'>` (decision 3). No new export from `@dawcore/components` for it.
- No undo (decision 4). Overlaps are not checked (#960). No cross-field `end < start` rule.
- The #980 number rules stay for every element request (`utils/html-numbers.ts`, `START`/`END`/`START_TICK`/`END_TICK` specs in `daw-annotation.ts`).
- No cross-package re-export; import `createAnnotationStore`, `AnnotationStore`, `AnnotationData` from `@waveform-playlist/core`.
- dawcore's `@waveform-playlist/core` peer floor rises to the first core version that has the store AND every other core name dawcore imports (the store: `13.0.0-next.2`).
- Changeset: `patch` for `@dawcore/components` only.
- Scratch files go in the session scratchpad, never `/tmp`. Check port 3000 (`lsof -nP -iTCP:3000 -sTCP:LISTEN`) before `pnpm build`, `pnpm test` or a checkout; with your own server use port 3077 and `PORT=3077`.
- Every check (tests, typecheck, lint, build) is its own command; read the result before committing.
- Unit tests: `cd packages/dawcore && npx vitest run <file>`; the whole package before each commit that changes behaviour.

## Review Focus

1. **A framework that reuses nodes (index keys).** Deleting item a of a, b, c: N1 gets id b and b's values, N2 gets c, N3 is removed, in one task. Expect the store to hold b and c with their values, no warning. Test: Task 2 (`reconcile`, "node reuse") and Task 10 (e2e, real DOM).
2. **Replace-then-remove with a read in between** (`append(newX); track.annotations; oldX.remove()`). Expect newX live, no warning. Test: Task 2 ("read flush leaves waiting") and Task 5 (`TrackAnnotations`).
3. **Page load with definitions registered before parsing.** Expect every annotation with its full text and no `daw-annotation-update` at load. Test: Task 1 (browser check) and Task 10 (e2e page with an early module).
4. **A drag while the page writes another annotation's text or edge.** Expect the page's write to survive the next pointer move and the cancel. Test: Task 4 (merge) and Task 8 (drag handler).
5. **Typing in `<daw-annotation-list>` then re-rendering the page's children with the original text** (the framework case in the spec, "What a page that reads the attributes does instead"). Expect the list edit to stay (the text attribute did not change, so no request). Test: Task 9.

---

### Task 1: Browser checks of the unrun premises

The spec's parsing rule, record types and timer judgement were reasoned, not run. Run them in Chromium before building on them.

**Files:**
- Create (scratch, not committed): `<scratchpad>/983-probes/premises.html`, `<scratchpad>/983-probes/premises.mjs` (a Playwright script)

**Interfaces:**
- Produces: a findings table, pasted into the spec under a new heading "Checked in Chromium" (commit it).

- [ ] **Step 1: Write a probe page and script.** The page defines a custom element `x-item` and `x-list` (each logging `connectedCallback` with `this.textContent`) in an inline classic `<script>` BEFORE the markup `<x-list><x-item>one</x-item><x-item>two</x-item></x-list><p>after</p>`, and a `MutationObserver` on the list (`childList`, `characterData`, `subtree`, `attributes`). The script (run with `node`, Playwright's `chromium`, `page.setContent` is not enough: serve the file with `page.route` or `file://`) records:
  1. the text each `x-item` has in `connectedCallback` (expected: empty while parsing);
  2. at each microtask checkpoint during parsing (log from a `queueMicrotask` queued in `connectedCallback`): whether the previous sibling `x-item` has its full text (expected: yes), whether `list.lastChild === this` and whether `list.nextSibling` is null (expected: the list has no next sibling until `<p>` is parsed);
  3. after load: `item.textContent = 'z'` gives one `childList` record on the item; `item.firstChild.data = 'z'` gives one `characterData` record;
  4. `observer.takeRecords()` after a mutation, then await a microtask: the callback is NOT called;
  5. the same element defined AFTER parsing (a second page, definition in a module script): `connectedCallback` during the upgrade sees the full text.
- [ ] **Step 2: Run it.** `node <scratchpad>/983-probes/premises.mjs`. Expected: the five results above.
- [ ] **Step 3: Record.** Add "Checked in Chromium (2026-12-xx)" to the spec with each result and the Chromium version. If ANY result differs from the expected, stop and report to the maintainer before Task 2 (the parsing rule and the judgement depend on them).
- [ ] **Step 4: Commit** the spec change: `git commit -m "docs: Chromium checks of the annotation design's premises (#983)"`.

---

### Task 2: The reconcile function

The rules of one flush, as a pure function. Spec: "Entry", "The flush", "Ids", "Moves".

**Files:**
- Create: `packages/dawcore/src/annotations/reconcile.ts`
- Test: `packages/dawcore/src/__tests__/annotation-reconcile.test.ts`

**Interfaces:**
- Produces:

```ts
/** A direct <daw-annotation> child as the track sees it at the flush, in DOM order. */
export interface ChildView<E> {
  element: E;
  /** The id it asks for: its `id` attribute, else its generated id. */
  requestedId: string;
  /** Its declaration, used when it enters from its declaration. */
  declared: AnnotationData;
  /** True when the parsing test says it may still be filling (Task 3). */
  mayBeParsing: boolean;
}

/** Values an element carries in from elsewhere (a move, or the stash). */
export interface Carried {
  data: AnnotationData;
  wasSelected: boolean;
}

export interface ReconcileInput<E> {
  current: readonly AnnotationData[];
  /** element → id of the annotation it is linked to, for this track. */
  links: ReadonlyMap<E, string>;
  children: readonly ChildView<E>[];
  /** Elements entering with values from elsewhere (move take-over, stash). */
  carried: ReadonlyMap<E, Carried>;
  /** Elements refused earlier (detached): they never enter by themselves. */
  detached: ReadonlySet<E>;
  /** 'read': refuse nothing, leave conflicts waiting. 'judge': refuse them. */
  mode: 'read' | 'judge';
}

export interface ReconcileResult<E> {
  next: AnnotationData[];          // sorted by start, a new array; `current` when nothing changed
  links: Map<E, string>;
  renamed: Map<string, string>;    // old id → new id, true renames only
  removed: Set<string>;            // ids that left (removal, refused move-in's old annotation is not here)
  waiting: E[];                    // left for a later flush (conflicts in 'read', parsing children)
  refused: Array<{ element: E; id: string; heldBy: E }>; // 'judge' only: newly detached
  refusedRekeys: Array<{ element: E; wanted: string; heldBy: E }>; // stay linked under the old id
  selectedCarriedIds: string[];    // carried annotations that were selected
}

export function reconcile<E>(input: ReconcileInput<E>): ReconcileResult<E>;
```

Algorithm (the order is the spec's, "Ids", "Resolution in a flush"):
1. **Removals:** a linked element no longer among `children` → its annotation leaves (`removed`).
2. **Re-keys until stable:** for each linked child whose `requestedId` differs from its linked id, try the new id; it is free when no other annotation's FINAL id is it. Two re-keys asking for one id: the first child in DOM order takes it. Repeat until no change; a refused re-key can refuse another; a cycle a→b, b→a succeeds. Refused ones go in `refusedRekeys` (in both modes: the element stays linked; the caller warns only in `judge`).
3. **Entries and carried in DOM order:** an unlinked child that is not `detached` and not `mayBeParsing`: its data is `carried.get(el)?.data` (id = its `requestedId` unless carried, then the carried id) else `declared`. If its id is held after step 2: `read` → `waiting`; `judge` → `refused` (with the holder). A `mayBeParsing` child → `waiting`.
4. `next` sorted by `start` (stable), `current` itself when the list and links are unchanged.

- [ ] **Step 1: Write the failing tests** (plain objects as `E`, e.g. `{ name: 'N1' }`):
  - `enters children from their declarations in start order`
  - `node reuse with index keys: a,b,c minus a ends as b,c with no refusal` (links N1→a, N2→b, N3→c; children N1 requesting b, N2 requesting c, N3 absent; current a,b,c with values; assert `next` ids [b, c], N1's annotation keeps a's values under id b, `refusedRekeys` empty, `removed` = {c})
  - `a rename cycle a→b, b→a is valid`
  - `two re-keys to one id: first in DOM order wins, the other is refused and stays linked`
  - `a refused re-key can refuse another (until stable)`
  - `replace-then-remove in one flush enters the new element`
  - `read mode leaves a held-id entry waiting; judge mode refuses it naming the holder`
  - `a detached element does not enter when its id is free`
  - `a carried element enters with its carried values and selection flag`
  - `a child that may be parsing waits`
  - `returns current when nothing changed`
- [ ] **Step 2: Run.** `cd packages/dawcore && npx vitest run src/__tests__/annotation-reconcile.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement `reconcile` in `packages/dawcore/src/annotations/reconcile.ts`.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(dawcore): reconcile rules for annotation flushes (#983)`.

---

### Task 3: The parsing test and the event diff

Two small pure helpers. Spec: "Entry" (parsing), "Events".

**Files:**
- Create: `packages/dawcore/src/annotations/parsing.ts`, `packages/dawcore/src/annotations/changed-ids.ts`
- Test: `packages/dawcore/src/__tests__/annotation-parsing.test.ts`, `packages/dawcore/src/__tests__/annotation-changed-ids.test.ts`

**Interfaces:**
- Produces:
  - `mayStillBeParsing(parent: Element, child: Element): boolean` — true iff `parent.ownerDocument.readyState === 'loading'`, `parent.lastChild === child`, and neither `parent` nor any ancestor has a `nextSibling`.
  - `changedIds(previous: readonly AnnotationData[], next: readonly AnnotationData[]): string[]` — ids present in both whose `start`, `end`, `startTick`, `endTick` or `lines` (element-wise) differ, in `next` order. Ids only in one list are not "changed".

- [ ] **Step 1: Failing tests.** Parsing: build trees in happy-dom and stub `readyState` with `Object.defineProperty(document, 'readyState', { value: 'loading', configurable: true })` (restore after): `true for the last child of an open parent`; `false when a whitespace node follows the child`; `false when the parent has a next sibling`; `false when an ancestor has a next sibling`; `false once the document is not loading`. Diff: `values compared, not identity` (equal copies → []); `lines compared element-wise`; `a lone tick change counts`; `ids only in one list are not changed`.
- [ ] **Step 2: Run** both files → FAIL.
- [ ] **Step 3: Implement** both functions.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(dawcore): parsing test and value diff for annotations (#983)`.

---

### Task 4: The drag merge

Replaces `applyBoundaryResults` / `applyTickBoundaryResults` (`daw-annotation-track.ts:48-100`) with pure functions over lists. Spec: "Edits made by the library", "Drag merge", "A linked tick-based neighbour".

**Files:**
- Create: `packages/dawcore/src/annotations/boundary-merge.ts`
- Test: `packages/dawcore/src/__tests__/annotation-boundary-merge.test.ts`

**Interfaces:**
- Produces:

```ts
export type EdgeUnit = 'seconds' | 'ticks';

export interface EdgeConverters {
  ticksToSeconds(ticks: number): number;
  secondsToTicks(seconds: number): number;
}

/**
 * Merge boundary-math results into the CURRENT list. `results` are in `unit`
 * (tick space for 'ticks', as `tickSpaceData` builds it). Writes, for each id in
 * `touched` or changed by `results` against `snapshot`, only the edge fields
 * that differ from `current`; every other field and annotation is kept.
 * A tick-based annotation gets rounded ticks + derived seconds; a seconds-based
 * one gets seconds. In 'seconds' unit, a tick-based neighbour that the result
 * moved gets ticks = round(secondsToTicks(edge)) and the DRAGGED edge is set
 * to ticksToSeconds of that tick, so the two edges meet exactly; the timeline
 * clamp `maxSeconds` is applied after.
 * Returns `current` when nothing differs.
 */
export function mergeBoundaryEdges(args: {
  current: readonly AnnotationData[];
  snapshot: readonly AnnotationData[];
  results: readonly AnnotationData[];
  touched: ReadonlySet<string>;
  draggedId: string;
  draggedEdge: 'start' | 'end';
  unit: EdgeUnit;
  convert: EdgeConverters;
  maxSeconds: number;
  /** The store's list at drag start (store units): an edge the result left at the snapshot is written back from here. */
  origin: readonly AnnotationData[];
}): readonly AnnotationData[];

/** The ids whose edges `results` changed against `snapshot` (to grow `touched`). */
export function edgeChangedIds(snapshot: readonly AnnotationData[], results: readonly AnnotationData[]): string[];
```

- `tickSpaceData` stays (move it here from `daw-annotation-track.ts`, taking `AnnotationData` instead of an element: `tickSpaceData(a: AnnotationData, convert: EdgeConverters): AnnotationData`).

- [ ] **Step 1: Failing tests:**
  - `a move back to the start writes the snapshot edges back` (move 1 sets A.end/B.start 6; move 2 results = snapshot; with touched {A,B} the store returns to 5/5)
  - `keeps a page write to another field and another annotation` (current has new lines on A and a changed C; merge keeps them)
  - `tick-based annotation gets rounded ticks and derived seconds`
  - `seconds drag with a linked tick-based neighbour writes its ticks and the edges meet exactly` (ppqn 24, 60 bpm converters; assert dragged.end === neighbour.start exactly)
  - `returns current when nothing differs`
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(dawcore): boundary merge over the current annotation list (#983)`.

---

### Task 5: `TrackAnnotations`, the track's owner

Spec: "Owner table", "Entry", "The flush", "Ids", "Moves", "Reading", "Events".

**Files:**
- Create: `packages/dawcore/src/annotations/track-annotations.ts`
- Test: `packages/dawcore/src/__tests__/track-annotations.test.ts`

**Interfaces:**
- Consumes: `reconcile` (Task 2), `mayStillBeParsing`, `changedIds` (Task 3).
- Produces (internal, not exported from the package):

```ts
export type AnnotationLinkState = 'pending' | 'live' | 'detached';

export interface AnnotationRequest {
  start?: number; end?: number;
  startTick?: number | null; endTick?: number | null; // null removes the tick
}

export class TrackAnnotations {
  constructor(track: HTMLElement); // creates the store and the life-long observer
  /** Read flush: applies, refuses nothing; schedules the judgement when something waits. */
  flush(): void;
  /** Flush, then the list sorted by start (the store's frozen array). */
  list(): readonly AnnotationData[];
  /** The page's view: getAnnotations flushes and returns a frozen array of frozen items, same array until a change. */
  readonly view: Pick<AnnotationStore, 'getAnnotations' | 'subscribe'>;
  stateOf(el: Element): AnnotationLinkState;
  /** Flush; the linked annotation (or stashed values while a move waits), else null. */
  liveData(el: Element): AnnotationData | null;
  /** A page request on a live element (synchronous, does NOT flush). No-op for pending/detached. */
  request(el: Element, change: AnnotationRequest): void;
  /** Library write: flushes first, then one store.update; `fn` must use only `current`. */
  write(fn: (current: readonly AnnotationData[]) => readonly AnnotationData[]): void;
  /** Synchronous move take-over (element connected into this track while live elsewhere). */
  takeOver(el: Element): void;
  /** Called by the taking owner: fires onBeforeRemove, then removes the element's annotation here in one store.update, and returns its values. */
  releaseTo(el: Element): { data: AnnotationData; wasSelected: boolean } | null;
  /** Called synchronously before ids leave this store (removal, move-out): a drag cancels here. */
  onBeforeRemove(listener: (ids: ReadonlySet<string>) => void): () => void;
  /** Called after a flush that renamed or removed ids (holders: selection, drag, list edit). */
  onIdsChanged(listener: (change: { renamed: ReadonlyMap<string, string>; removed: ReadonlySet<string> }) => void): () => void;
  /** Store subscription for views (controller, list). */
  subscribe(listener: () => void): () => void;
}

/** The element → owner link, set and read by TrackAnnotations only. */
export function ownerOf(el: Element): TrackAnnotations | null;
```

Behaviour to implement (each is a spec sentence; cite the section in a comment):
- The observer: `childList`, `characterData`, `attributes` with `attributeFilter: ['id']`, `subtree: true`; created in the constructor, never disconnected. Filter records per "What the observer reports". The callback runs a read flush.
- One flush = collect children views (`:scope > daw-annotation`, `mayStillBeParsing`), the stash and take-over values, run `reconcile` (mode `read`), commit once with `store.update` when `next !== current`, update links and selection BEFORE the commit (so subscribers read matching state), re-entrancy flag (a flush during a flush returns at once), then call `onIdsChanged`. When `waiting` is non-empty or the stash is non-empty, schedule the judgement timer (`setTimeout(…, 0)`, one per track).
- The judgement timer: flush with mode `judge`; detach `refused` (set `:state(detached)` via the element's hook, Task 6), warn once per element naming the holder (`'[dawcore] daw-annotation "<id>": another <daw-annotation> in this track holds the id ("<holder id or position>") — not entered'`), warn for `refusedRekeys`, drop the stash, re-schedule if `waiting` has parsing children.
- The removal stash: a removal applied by a READ flush keeps `{ data, wasSelected }` by element until the judgement; `takeOver`/entry of that element uses it.
- Move: when a removed element is now a direct child of another `<daw-annotation-track>` whose `TrackAnnotations` exists, do not remove; call `other.flush()` and let it take over (it calls back `releaseTo(el)` on this owner, which fires `onBeforeRemove` then removes in one `store.update`). Commit order: the new store's update, then the old store's.
- Selection: the track's selection lives here (`selectedId`, get/set with the existing validation and the `daw-annotation-select` dispatch moved from the track; the detail's `annotation` is a fresh mutable copy); after a flush apply the holder rule ("Ids"): keep when the id is still listed; follow a true rename; clear when gone.
- `daw-annotation-update`: after each store notification queue one microtask; there diff `changedIds(lastDispatched, current)`, dispatch on the element now linked to each id, set `lastDispatched = current`. Entries do not count (an id new to the list is not "changed").
- The store is `createAnnotationStore([])` with no `beforeChange`.

- [ ] **Step 1: Failing tests** (happy-dom; define `daw-annotation`/`daw-annotation-track` by importing the elements AFTER Task 6/7 — for this task use a minimal test element `<x-ann>` registered in the test file that exposes `declared` and an `id`, and construct `new TrackAnnotations(host)` on a plain `<div>`; Task 7 re-runs the same behaviours through the real elements):
  - `appendChild then list() includes the child synchronously` (flush on read)
  - `textContent change is a request at the next flush, and a read sees it`
  - `replace-then-remove with a read in between enters the new element; no warning`
  - `duplicate id is refused only at the judgement timer, with a warning naming the holder` (fake timers)
  - `node reuse in one task re-keys without warning`
  - `a removal applied by a read keeps the values for a same-task move` (fragment append, read, append to a second host)
  - `moving into another host moves the annotation as it is; the old store loses it; commit order new then old`
  - `a refused move drops the annotation from the old store` (after the judgement)
  - `daw-annotation-update fires once per task per changed annotation, not on entry, not for equal values`
  - `the view's getAnnotations is frozen and stable until a change`
  - `a flush inside a store subscriber does not nest` (subscriber calls `list()`)
  - `observer keeps running while the host is disconnected`
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; then the whole package `npx vitest run` (expect the old annotation tests to still pass: nothing uses the class yet).
- [ ] **Step 5: Commit** `feat(dawcore): TrackAnnotations owns a track's annotations (#983)`.

---

### Task 6: `<daw-annotation>` reads and requests through its owner

Spec: "The element states", "Ticks", "Ids".

**Files:**
- Modify: `packages/dawcore/src/elements/daw-annotation.ts`
- Test: `packages/dawcore/src/__tests__/daw-annotation.test.ts` (rewrite the attribute-writing assertions)

**Interfaces:**
- Consumes: `ownerOf(el)`, `TrackAnnotations.stateOf/liveData/request/takeOver` (Task 5).
- Produces: unchanged public names (`start`, `end`, `startTick`, `endTick`, `isTickBased`, `annotationId`, `toAnnotationData()`); internal `declaredData(): AnnotationData` (the declaration, read by `TrackAnnotations`), `_setDetached(on: boolean)` (custom state, guarded `attachInternals` as `<daw-clip>`).

Changes:
- `start` / `end`: drop `reflect` and `hasChanged`; keep `noAccessor`, `useDefault`, `ATTRIBUTE_TEXT`. Getter: `liveData(this)?.start ?? this._start`. Setter: parse with the #980 spec (refused → return, as today); always update the declaration `_start` when the set came from the attribute OR the element is not live; when live → `owner.request(this, { start })` and do NOT touch the declaration from a property set (the attribute keeps the page's text; the declaration is what the attribute says). Decision 7: when live, tick-based, and `track.isDrawnByEditor` (Task 7) → warn once (`'[dawcore] daw-annotation "<id>": start/end of a tick-based annotation are derived from start-tick/end-tick in an editor — set startTick/endTick'`) and change nothing.
- `startTick` / `endTick`: remove `_writeTickAttribute` and the `_fromAttribute` flag; same live/declaration split; `null` → `request({ startTick: null })`.
- `annotationId`: live → the linked id; else `this.id || this._generatedId`.
- `toAnnotationData()`: live → `liveData` copy; else the declaration (lone tick now included in the live case only as the store has it).
- `updated()`: the half-tick warning reads `_startTick` / `_endTick` (private fields, never the getters). Remove the `daw-annotation-update` dispatch (Task 5 owns it).
- `connectedCallback` / `connectedMoveCallback`: if this element is live in another owner and its parent is a `<daw-annotation-track>` with an owner → `parentOwner.takeOver(this)`; drop the `setTimeout` entry; keep dispatching `daw-annotation-connected` (deferred as today).
- JSDoc: replace "ARE the single source of truth" and "Reflected" with the declaration/live wording.

- [ ] **Step 1: Failing tests** (real elements in a real `<daw-annotation-track>`; Tasks 6 and 7 are built back to back and these tests pass after Task 7 Step 3):
  - `a property set on a live element writes no attribute` (`el.start = 3` → `getAttribute('start')` stays `"1"`, `el.start === 3`)
  - `an attribute change on a live element is a request`
  - `a refused value changes nothing and keeps the page's text` (#980 regression)
  - `pending element reads and changes its declaration`
  - `seconds set on a tick-based annotation in an editor is refused with a warning; outside an editor it is a request`
  - `clearing a tick makes it seconds-based at its current seconds`
  - `id change on a live element re-keys at the next flush`
  - `no attribute is written at connect or on any edit` (snapshot `outerHTML` before and after edits)
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** this file → PASS.
- [ ] **Step 5: Commit** together with Task 7 (they are not each a finished state).

---

### Task 7: `<daw-annotation-track>` owns a `TrackAnnotations`

Spec: "Reading", "Edits made by the library", decision 7's "In an editor".

**Files:**
- Modify: `packages/dawcore/src/elements/daw-annotation-track.ts`
- Test: `packages/dawcore/src/__tests__/daw-annotation-track.test.ts`, `daw-annotation-track-keyboard.test.ts`, `daw-annotation-track-undefined-editor.test.ts` (update)

**Interfaces:**
- Consumes: Task 4 (`mergeBoundaryEdges`, `edgeChangedIds`, `tickSpaceData`), Task 5.
- Produces:
  - `get annotationStore(): Pick<AnnotationStore, 'getAnnotations' | 'subscribe'>` (read-only)
  - `get annotations(): AnnotationData[]` — fresh mutable copies `{ ...a, lines: [...a.lines] }` of `owner.list()`, sorted by start
  - `get annotationElements(): DawAnnotationElement[]` — unchanged meaning (children sorted by read `start`)
  - `_owner: TrackAnnotations` (internal; read by the controller, the drag handler, the list)
  - `isDrawnByEditor: boolean` (internal) — set by the controller when it registers the track, cleared when it drops it or the editor disconnects
  - `activeAnnotationId` get/set delegates to the owner's selection

Changes:
- Construct `this._owner = new TrackAnnotations(this)` in the constructor (life-long observer). Its first `flush()` reads the children (covers `customElements.upgrade` out of the document).
- Remove `applyBoundaryResults`, `applyTickBoundaryResults`, the element version of `tickSpaceData`, and the `_childObserver` selection observer (the owner's holder rule replaces it).
- Selection methods, `playActive`, `_activeElement` (→ `_activeAnnotation(): AnnotationData | null`) read `annotations`.
- `_moveBoundary`: compute exactly as today over `this._owner.list()` (tick space via `tickSpaceData`), then `this._owner.write(current => mergeBoundaryEdges({ current, snapshot: <the list used>, results, touched: new Set(edgeChangedIds(...)), … }))`.
- `updated()`: on `editable` change also dispatch an internal event the lists listen for: `this.dispatchEvent(new Event('daw-annotation-track-drawn-change'))` (not bubbling; Task 9 listens on the track). Name it in the `events.ts` comments as internal, not in `DawEventMap`.
- JSDoc and comments: "single source of truth" wording replaced.

- [ ] **Step 1: Failing tests:** `annotationStore exposes getAnnotations and subscribe only`; `annotations are mutable copies`; `boundary keys change the store, not the attributes`; `selection survives a re-render that replaces children with the same ids`; `selection follows a true rename`; `selection clears when its annotation is removed`; `an annotation added by appendChild is selectable at once`; plus Task 6's tests now passing.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** Tasks 6 and 7.
- [ ] **Step 4: Run** the annotation test files, then the whole package. Fix the existing tests that asserted attribute writes: each such assertion becomes a read of the live property plus an assertion that the attribute kept the page's text. List every removed `it('…')` name against the base (`comm -23` of the sorted names) and map each to its replacement in the commit message body.
- [ ] **Step 5: Typecheck** `pnpm --filter @dawcore/components typecheck` → 0 errors.
- [ ] **Step 6: Commit** `feat(dawcore)!: annotation elements are a declaration; the track's store is live (#983)`.

---

### Task 8: The editor: controller, sweep and drag

Spec: "The sweep's triggers", "Drag merge", decision 7, "Reading" (`box-label`).

**Files:**
- Modify: `packages/dawcore/src/controllers/annotation-controller.ts`, `packages/dawcore/src/interactions/annotation-drag.ts`, `packages/dawcore/src/elements/daw-editor.ts` (annotation wiring, the `ppqn` setter at `:642`, the tempo callback setters, the statechange sweep at `:3895`)
- Test: `annotation-controller.test.ts`, `annotation-drag.test.ts`, `daw-editor-annotations.test.ts`

**Interfaces:**
- Consumes: `track._owner` (`subscribe`, `list`, `write`, `onBeforeRemove`, `onIdsChanged`), `track.isDrawnByEditor`, Task 4.
- Produces: `AnnotationController.deriveSecondsCaches()` kept as the sweep's name; `AnnotationDragHandler.cancel()` unchanged.

Changes:
- Controller: `handleTrackConnected` sets `track.isDrawnByEditor = true`, subscribes to `track._owner` (unsubscribe on removal and in `hostDisconnected`, which also sets `isDrawnByEditor = false` on each track); the subscription runs the sweep then `requestUpdate()`. Remove the `daw-annotation-update` / `-select` / `-connected` listeners and the `<daw-annotation>` branch of the removal observer (keep `<daw-annotation-track>` removal, nested included).
- Sweep: `track._owner.write(current => …)` setting `start`/`end` of each tick-based annotation to `_ticksToSeconds(tick)` when different; skip a non-finite or negative result with one warning per annotation id (`'[dawcore] daw-annotation "<id>": tick-to-seconds gave <value> — seconds left as they are'`); returns `current` when nothing changes. It flushes first (by `write`), never reads inside the callback.
- Triggers: store change (subscription), registration, `bpm` (existing statechange branch), the `ppqn` setter and the `secondsToTicks` / `ticksToSeconds` setters (call `this._annotations.deriveSecondsCaches()`).
- `renderLanes`: iterate `track.annotations`; `box-label="id"`: show `a.id` unless it matches `/^annotation-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/`, then the 1-based position.
- Drag: snapshot from `track._owner.list()` (tick space via `tickSpaceData`); keep a `touched: Set<string>` in `DragState`; each move: `track._owner.write(current => mergeBoundaryEdges({ … touched … }))` after adding `edgeChangedIds(snapshot, results)` to `touched`; cancel: `write(current => mergeBoundaryEdges({ current, snapshot, results: snapshot, touched, origin, … }))`, where `origin` is `track._owner.list()` taken at pointerdown (also passed on every move). Subscribe at pointerdown to `onBeforeRemove` (ids contain the dragged id → cancel, synchronously) and `onIdsChanged` (holder rule: renamed → re-key `annotationId`, `snapshot` and `touched`; removed and not renamed → teardown without restore); unsubscribe in `_teardown`.
- Pointerdown resolves the annotation from `track.annotations` (works for any annotation).

- [ ] **Step 1: Failing tests:** `a drag move changes the store and writes no attribute`; `a move back to the start restores the edges`; `a page text change during a drag survives the next move and the cancel`; `cancel restores every touched edge`; `removing the dragged element during a drag ends it as a cancel`; `a rename of the dragged annotation cancels the drag` (decision 9); `the sweep runs on a store change, on registration, on ppqn and on tempo callback changes`; `the sweep skips NaN with a warning and does not loop`; `box-label id hides generated ids`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the three files, then the whole package → PASS. `pnpm --filter @dawcore/components typecheck` → 0 errors.
- [ ] **Step 5: Commit** `feat(dawcore): the editor draws and edits annotations through the track's store (#983)`.

---

### Task 9: `<daw-annotation-list>` reads and edits the store

Spec: "Edits made by the library" (list text edit), owner table (selection mirror removed), "Events".

**Files:**
- Modify: `packages/dawcore/src/elements/daw-annotation-list.ts`
- Test: `packages/dawcore/src/__tests__/daw-annotation-list.test.ts`

**Interfaces:**
- Consumes: `track._owner.subscribe/write/onIdsChanged`, `track.activeAnnotationId`, the track's `daw-annotation-track-drawn-change` event (Task 7).

Changes:
- Replace `_ensureObserver` (the subtree `MutationObserver`) with a subscription to the resolved track's owner plus a listener for `daw-annotation-track-drawn-change` on the track; re-resolve when `for` or the track changes; unsubscribe on disconnect.
- Remove `_activeId`; read `this.track?.activeAnnotationId` at render; keep the `daw-annotation-select` listener only for the scroll-into-view.
- `_commitEdit(a, span)`: `track._owner.write(current => current.map(x => x.id === id ? { ...x, lines: text.length ? text.split('\n') : [''] } : x))` where `id` is the editing id after the holder rule (subscribe to `onIdsChanged` while editing: renamed → follow; removed → drop the edit). The element's `textContent` is not touched.
- `_annotationElement` removed (no element lookups).

- [ ] **Step 1: Failing tests:** `a list edit changes the store and not the element's text`; `the page re-rendering the original text after a list edit does not undo it` (set the element's text to its current declaration again → no record, no change); `the list redraws on editable change`; `the active row follows track.activeAnnotationId`; `an edit commits to the new id after a rename`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; whole package → PASS; typecheck → 0 errors.
- [ ] **Step 5: Commit** `feat(dawcore): the annotation list edits the track's store (#983)`.

---

### Task 10: E2E in Chromium

Spec: everything a page can see. Load the `e2e-playwright` skill first.

**Files:**
- Create: `e2e/dawcore-annotation-store.spec.ts`
- Create: `examples/dawcore-native/annotation-store-probe.html` only if no existing page serves the cases (prefer `examples/dawcore-native/annotations.html` and `sonnet.html` via the dawcore-native Vite server; check `e2e/global-setup.ts` and how `dawcore-annotation-lane-height.spec.ts` reaches its page, and follow it)

Tests (`test(…)` names):
- `an edge drag changes annotations and writes no attribute` (real `page.mouse` drag; `getAttribute('start')` unchanged; `track.annotations` changed)
- `a list text edit leaves the element's text as the page wrote it`
- `node reuse with index keys keeps ids with their values` (script: delete item a by rewriting ids/attrs/text of N1, N2 and removing N3 in one task; read `track.annotations`; no console warning)
- `replace then remove with a read in between keeps the new annotation`
- `moving an element into another track with moveBefore() moves its live values`
- `page load with definitions before parsing gives full text and no update event` (a page whose module is loaded before the markup; listen for `daw-annotation-update` from the start)
- `a tick-based neighbour carried by a seconds drag meets the dragged edge exactly` (beats-grid page or a probe page with a tick-based neighbour)

- [ ] **Step 1: Write the spec.**
- [ ] **Step 2: Prove each test can fail** by breaking the guarded line under the running dev server (skill `mutation-testing`, "breaking a guarded line by hand"; restore each break before the next): `reflect: true` back on `start` → the drag test fails; `el.textContent =` back in `_commitEdit` → the list test fails; `reconcile` judging re-keys one at a time → the node-reuse test fails; the judgement in `queueMicrotask` instead of the timer → the replace-then-remove test fails; no parsing wait → the page-load test fails. Record which test each break failed.
- [ ] **Step 3: Run** `PORT=3077 pnpm exec playwright test e2e/dawcore-annotation-store.spec.ts` (server per the e2e skill) → all PASS.
- [ ] **Step 4: Commit** `test(e2e): annotation store ownership in Chromium (#983)`.

---

### Task 11: Peer floor, changeset, documentation

Spec: "Constraints", "Docs to change", "What a page that reads the attributes does instead".

**Files:**
- Modify: `packages/dawcore/package.json` (core peer range), `packages/dawcore/COMPONENTS.md`, `docs/specs/web-components-migration.md`, `packages/dawcore/CLAUDE.md`, `packages/dawcore/notes/elements.md`, `.claude/skills/web-component-design/SKILL.md` ("Lit mechanics" citations), `website/static/llms.txt`, `PROJECT_STRUCTURE.md` (the new `src/annotations/` folder, by hand: not prettier-formatted)
- Create: `.changeset/dawcore-annotation-store.md`

- [ ] **Step 1: The floor.** `git fetch origin` and read `git show origin/dev:packages/core/package.json` and `npm view @waveform-playlist/core dist-tags`. For each core name dawcore imports (`git grep -h "from '@waveform-playlist/core'" -- packages/dawcore/src ':!*__tests__*'`), find the first release commit after the commit that added it (`git log -S <name> --format=%h -- packages/core/src/index.ts | tail -1`, then the first `chore(release)` touching `packages/core/package.json` after it, `git merge-base --is-ancestor`), and take the highest. Write the peer as `>=13.0.0-next.N` (the `||` with `>=12.7.0` goes: 12.x has no store). Check `npm view @waveform-playlist/core@13.0.0-next.N version` exists.
- [ ] **Step 2: Changeset** (`patch`, `@dawcore/components`): what a page sees — the attributes and text are the declaration and are never written; live values from `annEl.start`/`end`/ticks/`toAnnotationData()` and `track.annotations`; `track.annotationStore` (read and subscribe); a property set no longer reflects; list edits do not change the element's text; tick-based seconds refused in an editor; `id` change re-keys; refused duplicates and moves are detached (`:state(detached)`); `daw-annotation-update` fires for text too and on any live change; serialising the markup does not carry edits; an element set aside and put back later enters from its declaration; render the attributes once (framework note); the core peer floor. Then `grep -rn "reflect\|start-tick\|daw-annotation" .changeset/` for pending changesets that describe the old behaviour (#976's tick-setter wording) and correct them.
- [ ] **Step 3: Docs.** Each file in the spec's "Docs to change" list; check every new sentence against the source line. Add the `<daw-annotation>` states and rows to the lifecycle section of `web-components-migration.md`.
- [ ] **Step 4: Checks** (each its own command): `pnpm lint` (0 errors, exit 0; check changed files have no new warnings), `pnpm typecheck`, `cd packages/dawcore && npx vitest run`, `pnpm --filter website build` (port 3000 check first).
- [ ] **Step 5: Commit** `docs(dawcore): annotation store ownership; core peer floor (#983)`.

---

### Task 12: Before the PR

- [ ] Run the whole e2e suite once (`PORT=3077 pnpm test`, nothing editing source meanwhile).
- [ ] `git rm docs/specs/2026-12-01-annotation-store-design.md docs/plans/2026-12-01-annotation-store.md` (the PR description carries the summary; keep the "Checked in Chromium" findings in the PR text).
- [ ] Open the PR (base `dev`), then the review rounds per the skill `review-rounds`; `revise-claude-md` before asking to merge.
