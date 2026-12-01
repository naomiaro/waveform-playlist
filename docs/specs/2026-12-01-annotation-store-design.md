# Annotation elements: the track's store owns the annotations (#983)

## Why

`packages/dawcore/CLAUDE.md`, "As close to the native DOM as possible" (maintainer, 2026-11-25): the markup is the page's declaration, the library writes no attribute, and live state is read from properties. `<daw-track>` and `<daw-clip>` follow it since #848. The annotation elements predate the rule (#607): the `<daw-annotation>` children ARE the data, and every edit writes the page's markup. A framework that renders the children (React, Vue, a template re-render) fights those writes; a page cannot tell what it declared from what the user edited.

## Owner table

Today (read on `dev` at 472bb526):

| State | Stored where (every place) | Who writes each place | Owner |
| --- | --- | --- | --- |
| `start` / `end` (seconds) | `<daw-annotation>` `_start` / `_end`, reflected to the `start` / `end` attributes | the page (attribute or property); edge drag and boundary keys (`applyBoundaryResults`, `daw-annotation-track.ts`, called from `interactions/annotation-drag.ts` and `_moveBoundary`); a cancelled drag restoring its snapshot; the tempo sweep (`AnnotationController.deriveSecondsCaches`) for tick-based annotations | the DOM |
| `startTick` / `endTick` | `_startTick` / `_endTick`, written to `start-tick` / `end-tick` by the setter | the page; tick-mode drag and keys (`applyTickBoundaryResults`) | the DOM |
| text (`lines`) | the element's `textContent` | the page; `<daw-annotation-list>` `_commitEdit` | the DOM |
| id | the `id` attribute, else a generated `annotation-<uuid>` per element | the page | the DOM |
| order | derived: `annotationElements` sorts by `start` | — | derived |
| selection | `track._activeAnnotationId`; a mirror in `<daw-annotation-list>` `_activeId`, kept in step by `daw-annotation-select` | the track; the list's mirror from the event | the track, plus a mirror |
| playing highlight | `AnnotationController._playingIds`, the list's `_playingId` | derived from time updates | view state (unchanged) |

After this change:

| State | Stored where | Owner | How others change it |
| --- | --- | --- | --- |
| an annotation (`id`, `start`, `end`, `startTick?`, `endTick?`, `lines`) | the track's `AnnotationStore` (core, `createAnnotationStore`), private to the track | the `<daw-annotation-track>` | the page through its `<daw-annotation>` elements (entry, requests, removal); the library through the track's store (the drag handler, the boundary methods, the list's text edit, the editor's tempo sweep). The page reads it through `track.annotations` and `track.annotationStore` (read and subscribe only) |
| the seconds of a tick-based annotation in an editor | the store's `start` / `end` of that annotation | derived from its ticks by the editor's tempo (`_ticksToSeconds`); written only by the library's tick writes (the sweep, and a drag or key that writes ticks with their derived seconds in the same write) | a page's seconds request is refused in an editor (decision 7) |
| the declaration | the `<daw-annotation>` attributes and text | the page | the page only; the library never writes them |
| selection | `track._activeAnnotationId` | the track | `track.activeAnnotationId = id`; the list reads `track.activeAnnotationId` when it draws (its `_activeId` mirror is removed, found on the way) |

Nothing else stores an annotation's values. A drag's snapshot is a gesture's saved start (put back on cancel), not a second owner.

**Invariant: every annotation in a track's store has exactly one live `<daw-annotation>` element, a direct child of that track, and every live element has exactly one annotation.** No annotation exists without an element.

## Decisions (maintainer, 2026-12-01)

1. **Owner (a):** each `<daw-annotation-track>` owns one core `AnnotationStore`, made with the element and kept for its life (as `<daw-editor>` keeps its arrangement across a reparent). Not one store per editor: a `<daw-annotation-list>` over a track outside any editor works today for text edits, and lanes are drawn per track.
2. **A page change to a live annotation's text content is a request**, as an attribute change is.
3. **The page changes annotations through the elements only** (revised after three review rounds; first decided as "read-only getter, and the page may call `set` / `update`"). `track.annotationStore` gives the page `getAnnotations()` and `subscribe()` only; the page saves from it and restores by rendering `<daw-annotation>` elements (as `examples/dawcore-native/sonnet.html` builds them). No handed-in store.
4. **No undo**, as today in both editors.
5. **A refused move drops the annotation** from the old track, with the element (which is detached in the new one).
6. *(Withdrawn with decision 3's revision: linking an element to an annotation no element holds. There are no such annotations.)*
7. **In an editor, setting the seconds of a live tick-based annotation is refused with a warning**; outside an editor it is a request (see "Ticks").
8. **A page change to a live element's `id` is a re-key request** (see "Ids").

## Native precedents

- `<input value>` / `input.value`: the attribute is the default, the property is live, setting the property never writes the attribute. `<daw-annotation start>` / `annEl.start`.
- `<track>` in `<video>`: removing the element removes what it declared; moving it moves it. Removing a `<daw-annotation>` removes its annotation; moving it into another track moves the annotation.
- `<option>` in `<select>`: the items are the elements; a script adds one by adding an element. A page adds an annotation by adding a `<daw-annotation>`.
- Custom states for runtime flags: `:state(detached)`, never an attribute.

## The element states

| State | When | `annotationId`, `start`, `end`, `startTick`, `endTick`, `toAnnotationData()` | A property set / attribute change / text change |
| --- | --- | --- | --- |
| **pending** | Not a direct child of a defined `<daw-annotation-track>`, or waiting to enter (see "Entry") | The declaration (`annotationId`: the `id` attribute, else its generated id) | Changes the declaration: what it enters with |
| **live** | It entered its track's store and is linked to its annotation | The store (`annotationId`: the id of its annotation) | A request to the store: synchronous for the number properties and attributes; at the next flush for text and `id` (a read flushes first). The attribute and text keep what the page wrote; a refused value (the #980 rules, decision 7) changes nothing |
| **detached** | A direct child of a track that refused it: at entry or on a move, another element of the track holds its id | The declaration | Changes the declaration only, one warning per element; `:state(detached)` (guarded `attachInternals`, as `<daw-clip>`) |

A detached element does not enter by itself when the id becomes free (the `<daw-clip>` rule: a refused element never enters on its own). Removing and re-adding it enters it again.

## Entry: the track enters its children

*My calls, from the reviews.* The track enters its children, not each child on its own timer.

- **On connect**, and at its first flush (a track upgraded while out of the document, `customElements.upgrade`, gets no `connectedCallback`), the track reads its `:scope > daw-annotation` children.
- **A `MutationObserver` on the track for its whole life** (`childList`, `characterData`, `attributes` filtered to `id`, `subtree: true`), created with the element and never disconnected, sees additions, removals, text changes and id changes, also while the track is out of the page. Nothing is re-read by a diff on reconnect.
- **When an entry happens.** The observer's callback (a microtask) flushes everything waiting, with one exception: while the document is loading (`document.readyState === 'loading'`), a child that is its track's LAST child may still be receiving its text from the parser, so it waits; it enters at a per-track timer (one task later) or at a later flush once it is no longer the last child or the document has loaded. (During parsing a microtask checkpoint can come after each child's start tag, before its text; the earlier children are complete by then.) A child added by a script enters at the callback.
- **Every read and method of the track, of its elements and of `track.annotationStore.getAnnotations()` first flushes** what is waiting, synchronously (`takeRecords()` plus the waiting entries, the loading exception aside). So `track.appendChild(a); track.activeAnnotationId = a.annotationId` selects as today, `el.textContent = 'x'; el.toAnnotationData().lines` reads `['x']`, and a track built with `createElement` lists its children before it is in the document, as today. **Number property and attribute sets do not flush** (they are synchronous requests on the element's own annotation; a flush there would split a framework's task, see "Ids").
- **A live element moved into another track** enters it synchronously from its `connectedCallback` / `connectedMoveCallback` (see "Moves"), after flushing the old track, so a text or id change made just before the move (`el.textContent = 'new'; B.appendChild(el)`) is applied in the old store and moves with the annotation. Records are applied by where the element is now, never replayed against a track it left.

### The flush

- One flush is ONE `store.update`, built from all waiting records (the callback's plus `takeRecords()`) and the waiting entries, reconciled against the current DOM. The track updates its element links and its selection before the commit, so a subscriber notified by the commit reads links and a selection that match the list. A re-entrancy flag makes a read during a flush (a subscriber reading `track.annotations` inside the commit's notification) see the committed list and not start a second flush.
- **A flush runs before a library `store.update`, never inside its callback.** A library callback builds the next list from its `current` argument only; it never reads `track.annotations` or an element getter (a flush there commits a nested update that the outer callback then overwrites: a reviewer's probe lost a removal this way). The pointer move, the boundary methods, the sweep and `_commitEdit` each flush first. The page has no `update` of its own (decision 3).
- **The elements' own lifecycle code reads private fields, never the flushing getters** (the half-tick warning in `updated()` reads the ticks today).
- **Warnings are given at the end of the task only**: a flush triggered by a read applies what it can and stays silent; the observer's callback warns for what is still refused (a duplicate id, a re-key). A framework that writes an id and then reads in the same task gets no false warning.
- Text that arrives after an element entered (a streamed page whose last child entered at the timer) is a text change like any other and fires `daw-annotation-update`. Documented, not suppressed.

### What the observer reports, and what the track takes from it

- Added and removed nodes count only when they are direct `<daw-annotation>` children of the track. A `<daw-annotation>` under a wrapper (`track > div > daw-annotation`) stays pending, as today.
- An `id` record counts only when its target is a direct `<daw-annotation>` child; the track's own `id`, a wrapper's and markup inside an annotation's text (`<b id>`) are ignored.
- A text change of an annotation is ANY record (`characterData`, or `childList`, which `el.textContent = …` gives) whose target is inside a direct-child annotation; the track then reads that annotation's `textContent` as today (markup inside it, a nested track's annotations included, contributes its text, as today).
- Whitespace and comment nodes directly in the track are ignored.

## Ids (decision 8)

A page change to a live element's `id` (the attribute or `el.id`) is a request: the annotation keeps its values and takes the new id in the store. Removing the `id` attribute re-keys to the element's generated id. An `id` change on a pending or detached element changes its declaration only. The element is linked to its annotation, not to its current `id` attribute.

*My calls, from the reviews:*

- **Re-keys are applied at the flush, all together, and judged on the final list.** The id changes, removals and entries of one flush are one `store.update`. A framework that reuses nodes (index keys; delete item a of a, b, c) sets `N1.id = b`, N1's values, `N2.id = c`, N2's values, and removes N3, in one task: judged one at a time `b` and `c` would still be held; judged on the final list, N1's annotation becomes b, N2's becomes c, and c's old annotation leaves with N3. The number sets in that task are synchronous requests on the annotation each element is linked to (whose id changes at the flush), so a subscriber may see, until the flush, annotation `a` carrying b's values (documented with the "told twice" note under "Events").
- **Resolution in a flush, until stable:** first the removals; then the re-keys of live elements (a re-key whose new id another live element keeps, after the other re-keys, is refused; a refused re-key can refuse another, so this repeats until nothing changes; a cycle a→b, b→a is valid); then the entries, each refused (detached) when its id is held after the re-keys. Core's store throws for a repeated id in the whole list (`store.ts`), so nothing reaches `update` before this is stable.
- **A re-key still refused** at the end of the task warns once, and the element stays linked to its annotation under the old id (`annotationId` reports it). It asks again at every later flush while its `id` still differs from its annotation's, so it succeeds once the id is free. A live element moved to another track while its re-key is refused moves its annotation under the old id, and the request continues there.
- **Holders of an id after a flush** (the selection, a drag in progress, a `<daw-annotation-list>` text edit, a pending `daw-annotation-update`): a holder keeps its id when the final list still holds it (node reuse stays with the item: index keys after the app swaps two items, the selection stays on the item the app selected); it follows a re-key only when its id is gone and its annotation was renamed (a true rename: the drag continues, the edit commits to the new id, the event carries the new id, and `daw-annotation-select` fires with the renamed annotation); when its id is gone and was not renamed, it is cleared or cancelled (the drag ends as a cancel, the edit is dropped, the selection clears).

## What the page does, and what follows

| The page… | Result |
| --- | --- |
| parses or appends a `<daw-annotation>` inside a track | It enters the store from its declaration (times, ticks, text, id) in start order (see "Entry"); refused (detached, warning) when another element of the track holds its id |
| sets `start` / `end` / `startTick` / `endTick` on a live element (attribute or property) | A request: the store's annotation changes and the list is kept in start order. A property set writes NO attribute (today it reflects). Overlaps are not checked (as today; #960) |
| changes a live element's text content | A request: the store's `lines` become the new text (split on `\n`, trimmed, as `toAnnotationData` does today) |
| changes a live element's `id` | A re-key request (see "Ids") |
| removes a live element, or moves it out of every track | Its annotation leaves the store. Removing a pending or detached element changes no store |
| moves a live element within its own track (`appendChild` of a child, `moveBefore()`) | No change (the order is the store's start order) |
| moves a live element into another track | See "Moves" |
| removes the `<daw-annotation-track>`, or reparents it | The track keeps its store, and its observer keeps running: a child added, removed or changed while the track is out of the page applies as usual. Its lane leaves the editor and comes back with it |
| wants to restore saved annotations | Renders `<daw-annotation>` elements from the saved list (`id`, `start`, `end`, ticks, text). There is no store write for the page |

### Moves

A live element moved into another track enters it synchronously from its `connectedCallback` / `connectedMoveCallback`: after flushing the old track, it takes its live values (times, ticks, text, id) from the old store, removes its annotation there and enters the new store with them, as it is. The old track's observer later sees the element gone and finds nothing to remove.

If another element of the new track holds the id, the move is refused (decision 5): the annotation leaves the old store (the element left it, as for a removal), and the element is detached in the new track with a warning, reading its declaration.

This differs from the `<daw-clip>` precedent in two places, both said in the docs: a refused `<daw-clip>` move leaves the element live, linked to its clip by id wherever it sits, while a refused `<daw-annotation>` move drops its annotation and the element reads its declaration; and a `<daw-clip>` moved into a pending track keeps its values, while a `<daw-annotation>` moved into a track that is out of the page gets no `connectedCallback`, so its annotation leaves the old store (the old track's observer) and it enters the new track from its declaration.

An element removed in one task and appended to another track in a later task enters from its declaration.

## Edits made by the library

| Edit | Today | After |
| --- | --- | --- |
| edge drag (each pointer move, computed from the drag-start snapshot) | element writes via `applyBoundaryResults` / `applyTickBoundaryResults` | one `store.update` per move (see below) |
| drag cancel (Escape, `pointercancel`, editor disconnect) | element writes of the snapshot | one `store.update` putting back the edge fields of every annotation the drag touched |
| `moveStartBoundary` / `moveEndBoundary` (and the keys) | element writes | one `store.update` |
| list text edit (`_commitEdit`) | `el.textContent = …` | `store.update` of that annotation's `lines`; the element's text is not touched |
| tempo sweep for tick-based annotations | `el.start = …` / `el.end = …` | one `store.update` of the seconds of every tick-based annotation whose seconds differ; nothing when none differ |

Every library write is valid by construction (the store has no `beforeChange`: the page cannot write it, and the element's requests already pass the #980 rules); the sweep skips a non-finite or negative result (a `ticksToSeconds` callback returning `NaN`) with one warning per annotation and leaves its seconds as they are.

**Drag merge.** The drag keeps the set of annotations it has touched. Each move computes the edges from the snapshot (as today) and writes, for every annotation in that set or changed by this move's result, the edge fields (`start` / `end`, or the ticks and their derived seconds) that differ from the current store; other fields and other annotations keep what is in the store, so a page's request during a drag (a text change, another annotation's edge) is not overwritten. A move back to the starting point writes the snapshot values back. A cancel puts back the edge fields of the touched set. If the page removes the dragged annotation during the drag, the drag ends as a cancel, with nothing to put back for the removed one; a re-key follows the rule for holders (see "Ids").

**A linked tick-based neighbour in a seconds-mode drag.** Today the drag writes the neighbour's seconds and the sweep puts them back (the neighbour never moves; the edges overlap). After: the drag writes the neighbour's TICKS (its seconds result converted with `_secondsToTicks`, rounded) with their derived seconds, and sets the dragged seconds edge to `_ticksToSeconds` of that rounded tick, so the two edges meet exactly (the #747 rule; otherwise up to half a tick apart: 20.8 ms at ppqn 24 and 60 bpm, over the 0.01 s link threshold, or overlapping). The clamp to the timeline's end comes after it. The tick-mode merge already meets exactly the other way round (a seconds-based neighbour gets seconds derived from the dragged tick).

**The sweep's triggers.** The editor's `AnnotationController` subscribes to the store of each track it draws; the sweep runs after every store change of those tracks (it writes only when a value differs, so its own write ends the loop), when a track is registered, when the engine's `bpm` changes (as today), and when `ppqn` or the tempo callbacks change (not triggers today). A page subscriber registered before the controller sees the list once with the old seconds, then again corrected (documented). In a tick-mode drag the sweep finds nothing to change.

## Ticks

- The store holds what the element requests, a lone tick too (`AnnotationData.startTick` / `endTick` are optional); an annotation is tick-based iff it has both, as today. Setting `startTick` then `endTick` on a live seconds-based annotation makes it tick-based at the second set; the half state warns once per element, as today. `track.annotations` can now carry a lone tick (today `toAnnotationData` drops it).
- Clearing a tick (`startTick = null`, or removing the attribute) on a live tick-based annotation removes it from the store's annotation: the annotation is seconds-based from its current seconds.
- **Decision 7:** in an editor, setting the seconds (`start` / `end`, attribute or property) of a live tick-based annotation is refused with a warning that names `startTick` / `endTick`. Outside an editor nothing derives the seconds, so the set is a request like for a seconds-based annotation. Today the value was written and then overwritten by the next sweep.
- **"In an editor"** means: the track is registered with a connected editor's `AnnotationController` (the sweep's owner). In the task between a track's connect and its registration, while the editor is out of the page (`hostDisconnected` empties its tracks), and for a track inside a shadow root the editor does not register (#978), a seconds set is a request; the sweep re-derives the seconds when the track is registered.
- There is no cross-field rule: an `end` before its `start` is accepted, as today (`COMPONENTS.md`: "Nothing checks"), so a two-step set (`el.start = 9; el.end = 12` from 5–8) passes through 9–8 and ends at 9–12.

## Reading

- `annEl.annotationId`, `start`, `end`, `startTick`, `endTick`, `isTickBased`, `toAnnotationData()`: from the store when live, from the declaration otherwise.
- `track.annotations`: the store's list as fresh copies (`{ ...a, lines: [...a.lines] }`, mutable, as today), in start order. The `daw-annotation-select` detail is such a copy too.
- `track.annotationStore`: `{ getAnnotations, subscribe }` (typed `Pick<AnnotationStore, 'getAnnotations' | 'subscribe'>` with core's type, no new export). `getAnnotations()` flushes first and returns the store's array (the same array until a change; frozen outside production builds, as core documents).
- `track.annotationElements`: the child elements as today, sorted by their read `start`; it includes pending and detached elements, so it no longer pairs one to one with `track.annotations` (documented).
- The lane, the list, the selection methods (`selectNext` / `Previous` / `First` / `Last`), `playActive`, `moveStartBoundary` / `moveEndBoundary`, the drag's pointerdown and the list's row lookups work from `track.annotations`.
- `box-label="id"` shows an annotation's id unless it has the generated form (`annotation-` followed by a UUID), then its 1-based position.
- `activeAnnotationId` accepts an id the store holds (after a flush); the selection is cleared when its id is gone after a flush (see "Ids" for a re-key). "Gone" is judged after a whole flush, so a script re-render that replaces the children with new elements of the same ids (removals and entries in one flush) keeps the selection, as today.
- **Order:** the track's writes keep the store's array in start order.
- **Restore needs the page's ids.** An element with no `id` attribute has a generated id that a reload does not keep: a page that saves to restore gives its elements `id`s.

## Events

- `daw-annotation-update` (`{ annotationId }`) fires on the element when its annotation's live values change, whatever changed them (a page request, a drag move, a key, the sweep, a text edit). It bubbles and composes as today. The track compares values (`start`, `end`, the ticks, `lines`), not object identity, and batches: the ids are collected from the store's notifications and dispatched once per id in a microtask (the `annotationId` resolved at dispatch, see "Ids"), so `el.start = 1; el.end = 2` in one task gives one event (as Lit's `updated()` gives today), a drag move and its cancel in one task give none, and a listener that sets a property does not re-enter a store write inside a setter call. An entry fires nothing (today the first render fires nothing). A change to a pending or detached element's declaration fires nothing. Text changes fire it (today they did not). Subscribers of the store are told synchronously on every commit, so one task can tell them more than once ("told twice": a sweep after a request, a re-key at the flush after number sets).
- The editor's `AnnotationController` and `<daw-annotation-list>` subscribe to the store of each track they draw (unsubscribe when the track is dropped or they disconnect). The list's subtree `MutationObserver` goes; it re-renders on the track's `editable` through the track (`updated()` already asks the editor to redraw for `editable`; it tells its lists too, the mechanism is the builder's). The controller keeps its `MutationObserver` for removals of `<daw-annotation-track>` elements (nested ones included); it no longer needs it for `<daw-annotation>` removals.
- `daw-annotation-connected` stays (an announcement that the element connected); the editor no longer draws from it.

## What a page that reads the attributes does instead

Read `track.annotations` (or `annEl.start` / `end` / `toAnnotationData().lines`), subscribe with `track.annotationStore.subscribe`, save from `track.annotations` (with page `id`s), and restore by rendering elements. None of the example pages read edited values back (`examples/dawcore-native/sonnet.html` only writes elements). The unit tests that assert on attributes or `textContent` after an edit (about 26 lines in dawcore's annotation tests; one e2e file touches `<daw-annotation>`) change to read the live properties, and gain an assertion that the attribute and text kept the page's declaration.

## Constraints

- No attribute, no text, no `style` is written by the library on any annotation element (#976).
- No cross-package re-export: dawcore imports `createAnnotationStore` / `AnnotationStore` from `@waveform-playlist/core`.
- **dawcore's core peer floor rises:** the store is in core from `13.0.0-next.2` (the release commit 8314563c is the first after #898, 7e843a07); `@dawcore/components` declares `>=12.7.0 || >=13.0.0-0`, and 12.x has no store. The plan reads `origin/dev`'s manifests and `npm view` (root `CLAUDE.md`, "Publishing Convention") and checks what else dawcore already imports from core before naming the floor.
- The #980 number rules stay for the element's requests.
- dawcore is zerover: the changeset is `patch` for `@dawcore/components`. The element behaviour is on `main` (0.0.38), so the changeset says what changed for a page.

## Non-goals

- Undo of annotation edits (decision 4).
- Store writes by the page, and a handed-in store (decision 3).
- Overlap validation (#960).
- `<daw-player>` hosting annotations (#477).
- Annotation elements inside a shadow root other than the track's light DOM (#978).

## Docs to change

- `packages/dawcore/COMPONENTS.md`: `<daw-annotation-track>`, `<daw-annotation>` (including `:271`, the events, and `:556`, "every set from code writes" for `start` / `end` and the tick setters), `<daw-annotation-list>`.
- `docs/specs/web-components-migration.md`: the annotation section ("edits … update the shared `<daw-annotation>` attributes"), the lifecycle section (the annotation states and rows; the #976 paragraph on the tick setters writing the attribute).
- `packages/dawcore/CLAUDE.md` (checklist item 6 cites `<daw-annotation start-tick>` as the setter-writes shape) and `notes/elements.md`.
- `.claude/skills/web-component-design/SKILL.md`, "Lit mechanics" (cites `daw-annotation.ts` for the `_fromAttribute` shape and the reflected `start` / `end`).
- `website/static/llms.txt` ("reflected `start`/`end`").
- The JSDoc of the three elements and the comments that say the attributes "ARE the single source of truth".

## Approaches considered

- **(a) A store per `<daw-annotation-track>`**: chosen.
- (b) One store per editor for all lanes: a list over a track outside an editor has no owner, and lanes are per track anyway.
- (c) Keep the DOM as the store, documented as the exception: the rule would keep an exception, and a framework that renders the children fights the writes.
- Within (a), letting the page also write the store (`set` / `update`): chosen first, withdrawn after three review rounds. It allowed annotations with no element, which needed id linking, restore-order rules, a flushing store wrapper and a priority rule between conflicting renames; every round found more there.

## Left to the builder

How the element finds its track (its `parentElement` when that is a defined `<daw-annotation-track>`); the internal track ↔ element link; how the track tells its lists to redraw on `editable`; the shape of the flush; how the tests are reorganised.
