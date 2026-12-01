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

**Invariant, after the end-of-task judgement (see "Entry"): every annotation in a track's store has exactly one live `<daw-annotation>` element, a direct child of that track, and every live element has exactly one annotation.** No annotation exists without an element. (Between a page's DOM change and the next flush the stores have not seen it yet; every read flushes first, see "Entry".)

## Decisions (maintainer, 2026-12-01)

1. **Owner (a):** each `<daw-annotation-track>` owns one core `AnnotationStore`, made with the element and kept for its life (as `<daw-editor>` keeps its arrangement across a reparent). Not one store per editor: a `<daw-annotation-list>` over a track outside any editor works today for text edits, and lanes are drawn per track.
2. **A page change to a live annotation's text content is a request**, as an attribute change is.
3. **The page changes annotations through the elements only** (revised after three review rounds; first decided as "read-only getter, and the page may call `set` / `update`"). `track.annotationStore` gives the page `getAnnotations()` and `subscribe()` only; the page saves from it and restores by rendering `<daw-annotation>` elements (as `examples/dawcore-native/sonnet.html` builds them). No handed-in store.
4. **No undo**, as today in both editors.
5. **A refused move drops the annotation** from the old track, with the element (which is detached in the new one).
6. *(Withdrawn with decision 3's revision: linking an element to an annotation no element holds. There are no such annotations.)*
7. **In an editor, setting the seconds of a live tick-based annotation is refused with a warning**; outside an editor it is a request (see "Ticks").
8. **A page change to a live element's `id` is a re-key request** (see "Ids").
9. **A drag is cancelled, like Escape, when the page changes the id of any annotation of the track** (the drag's start snapshot holds them all: an untouched one that left would stay a hard stop in its math, a renamed one could be overlapped), **when any annotation of the track leaves it** (moved to another track or removed), **and when the tempo changes during it** (`bpm`, `ppqn` or the tempo callbacks). Every touched edge goes back first; then the rename, the move or the sweep applies. *(Clarified while building, not the maintainer's text: "any annotation of the track" means any the track held when the drag began, which is what the drag's math holds; one appended during the drag does not cancel it. For a rename there is no point before the re-key's commit to hook, so the restore is a second commit right after it: a store subscriber sees the renamed annotation with the drag's edges for one commit, and the end state is the same.)* (Maintainer, 2026-12-01, after Task 8's review: an id-only swap looks like node reuse and made the drag edit the wrong annotation; a touched neighbour moved away kept a half-moved edge; a tempo change left the drag's snapshot stale and could commit an inverted annotation.)

## Native precedents

- `<input value>` / `input.value`: the attribute is the default, the property is live, setting the property never writes the attribute. `<daw-annotation start>` / `annEl.start`.
- `<track>` in `<video>`: removing the element removes what it declared; moving it moves it. Removing a `<daw-annotation>` removes its annotation; moving it into another track moves the annotation.
- `<option>` in `<select>`: the items are the elements; a script adds one by adding an element. A page adds an annotation by adding a `<daw-annotation>`.
- Custom states for runtime flags: `:state(detached)`, never an attribute.

## The element states

| State | When | `annotationId`, `start`, `end`, `startTick`, `endTick`, `toAnnotationData()` | A property set / attribute change / text change |
| --- | --- | --- | --- |
| **pending** | Not a direct child of a defined `<daw-annotation-track>`, or waiting to enter (see "Entry") | The declaration (`annotationId`: the `id` attribute, else its generated id) | Changes the declaration: what it enters with |
| **live** | It entered its track's store and is linked to its annotation; also while a move of it waits for the end-of-task judgement (it is then a child of the new track and still linked to its annotation in the old store, where its reads and requests go; or, when a read already removed it there, to its stashed values, see "Entry") | The store (`annotationId`: the id of its annotation) | A request to the store: synchronous for the number properties and attributes; at the next flush for text and `id` (a read flushes first). The attribute and text keep what the page wrote; a refused value (the #980 rules, decision 7) changes nothing |
| **detached** | A direct child of a track that refused it: at entry or on a move, another element of the track holds its id | The declaration | Changes the declaration only, one warning per element; `:state(detached)` (guarded `attachInternals`, as `<daw-clip>`) |

A detached element does not enter by itself when the id becomes free (the `<daw-clip>` rule: a refused element never enters on its own). Removing and re-adding it enters it again.

## Entry: the track enters its children

*My calls, from the reviews.* The track enters its children, not each child on its own timer.

- **On connect**, and at its first flush (a track upgraded while out of the document, `customElements.upgrade`, gets no `connectedCallback`), the track reads its `:scope > daw-annotation` children.
- **A `MutationObserver` on the track for its whole life** (`childList`, `characterData`, `attributes` filtered to `id`, `subtree: true`), created with the element and never disconnected, sees additions, removals, text changes and id changes, also while the track is out of the page. Nothing is re-read by a diff on reconnect.
- **When an entry happens.** The observer's callback (a microtask) flushes everything waiting, with one exception for a child the parser may still be filling. A child can be incomplete only while its track is still open in the parser, so it waits when ALL of these hold: `track.ownerDocument.readyState === 'loading'`; the child is `track.lastChild` (the last node, not the last element: the whitespace after `</daw-annotation>` already ends the wait); and neither the track nor any of its ancestors has a `nextSibling`. It enters at a per-track timer (one task later) or at a later flush once that no longer holds. (During parsing a microtask checkpoint can come after each child's start tag, before its text.) A script that runs after the track's end tag is itself a following sibling of the track or of an ancestor, so children a classic inline script builds during loading (as `sonnet.html` does) enter at once; `<template>` clones and `innerHTML` give complete children. The one case left that waits a task is a script inside the still-open track that appends a child.
- **Every read and method of the track, of its elements and of `track.annotationStore.getAnnotations()` first flushes** what is waiting, synchronously (`takeRecords()` plus the waiting entries, the parsing exception aside). An element's read flushes both the track it is linked to and the track it is a child of. So `track.appendChild(a); track.activeAnnotationId = a.annotationId` selects as today, `el.textContent = 'x'; el.toAnnotationData().lines` reads `['x']`, and a track built with `createElement` lists its children before it is in the document, as today. **Number property and attribute sets do not flush** (they are synchronous requests on the element's own annotation; a flush there would split a framework's task, see "Ids").
- **A refusal is final only at the end of the task** (*my call, from the third delta review P1–P3*). A flush triggered by a read applies what it can and refuses nothing: an entry or a move it would refuse (its id held) stays waiting, pending, and a re-key it would refuse stays asked. The end-of-task judgement runs in a TASK the track schedules itself (its per-track timer) whenever something is left waiting, not in the observer's callback and not in a microtask (*my call, fourth delta Q2*): a read's `takeRecords()` empties the record queue, so the browser may never call the callback; and a microtask queued at a read runs before a change the same task makes in a later microtask (a `.then`, an `await`, a framework that commits in a microtask). It flushes, detaches what is still refused and gives the warnings, each naming the element that holds the id. The observer's callback flushes as a read does (applies what it can, refuses nothing, schedules the timer when something waits); only the timer judges, detaches and warns, and a second timer finds nothing waiting. Warnings and `:state(detached)` therefore come one task after the change; until then the element waits.
- **A removal a read's flush applies keeps the removed values until the judgement** (*my call, Q3*): the track keeps them by element (a gesture-style stash, read only by the element it belongs to and dropped at the judgement), and an element that enters a track before then takes them, so a move through a temporary parent (`fragment.append(E)`, a read of A, `B.append(fragment)`) moves the annotation as it is, as without the read. The stash keeps whether the annotation was its track's selection, and a return to that track before the judgement selects it again (`fragment.append(E)`, a read of A, `A.append(E)` keeps the selection, as without the read; the read itself sees no selection). While such an element waits on an id conflict in a new track, its reads and requests go to the stashed values. So replace-then-remove (`track.append(newX); oldX.remove()`, a morph library's order) enters the new element whether or not something read the track in between.
- **A move is recognised wherever it is seen, and decided by one track: the one the element is in now** (*my calls, P6 and Q4*). A removal record whose element is now a direct child of another `<daw-annotation-track>` is not a removal: the old track's flush does nothing for that element except ask the track it is in to flush. That track decides: it takes the annotation with its live values (times, ticks, text, id), or leaves the move waiting (the element stays linked to its annotation in the old store). When it takes it, two commits follow, in this order: its own `store.update` entering the annotation, then one `update` of the old store removing it (a subscriber of both may see the annotation in both stores between the two; in a swap of two same-id annotations between two tracks one of the two moves necessarily commits the old store first, so there a subscriber of both may see it in neither for one commit); the take-over is idempotent by link, so a second flush finds nothing to do. Reconciling against the current DOM covers the chains: A → B → A is no move (A finds a child it is still linked to); A → B (waiting) → C drops B's waiting move and C decides; A → B (waiting) → out of every track is a removal from A. A drag in progress on the annotation is cancelled before the take-over, so the annotation moves with its pre-drag edges and its neighbours in A are put back too. The drag lives in the editor (`AnnotationDragHandler`); the track reaches it through the same internal track-to-editor channel the holder rule uses ("Ids"), built once. A live element entering a connected track triggers this at once from its `connectedCallback` / `connectedMoveCallback`, after flushing the old track and the new one, so a text or id change made just before the move (`el.textContent = 'new'; B.appendChild(el)`) is applied in the old store and moves with the annotation, and an id freed in the new track earlier in the task is free. Records are applied by where the element is now, never replayed against a track it left.

### The flush

- One flush is ONE `store.update`, built from all waiting records (the callback's plus `takeRecords()`) and the waiting entries, reconciled against the current DOM. The track updates its element links and its selection before the commit, so a subscriber notified by the commit reads links and a selection that match the list. A re-entrancy flag makes a read during a flush (a subscriber reading `track.annotations` inside the commit's notification) see the committed list and not start a second flush.
- **A flush runs before a library `store.update`, never inside its callback.** A library callback builds the next list from its `current` argument only; it never reads `track.annotations` or an element getter (a flush there commits a nested update that the outer callback then overwrites: a reviewer's probe lost a removal this way). The pointer move, the boundary methods, the sweep and `_commitEdit` each flush first. The page has no `update` of its own (decision 3).
- **The elements' own lifecycle code reads private fields, never the flushing getters** (the half-tick warning in `updated()` reads the ticks today).
- **Warnings are given at the end of the task only** (the end-of-task judgement above). A framework that writes an id and then reads in the same task gets no false warning.
- Text that arrives after an element entered (a streamed page whose last child entered at the timer, or a page where a node appended after an open ancestor during parsing, by an extension or an earlier script, ends the parsing test early) is a text change like any other and fires `daw-annotation-update`. No data is lost. Documented, not suppressed.
- **The first read after a DOM change notifies the store's subscribers** (its flush commits). `getAnnotations()` has the shape of a `useSyncExternalStore` snapshot function; a React app that reads it in the same task as its own DOM commit, before the track's microtask, has its subscriber called during render. Documented.

### What the observer reports, and what the track takes from it

- Added and removed nodes count only when they are direct `<daw-annotation>` children of the track. A `<daw-annotation>` under a wrapper (`track > div > daw-annotation`) stays pending, as today.
- An `id` record counts only when its target is a direct `<daw-annotation>` child; the track's own `id`, a wrapper's and markup inside an annotation's text (`<b id>`) are ignored.
- A text change of an annotation is ANY record (`characterData`, or `childList`, which `el.textContent = …` gives) whose target is inside a direct-child annotation; the track then reads that annotation's `textContent` as today (markup inside it, a nested track's annotations included, contributes its text, as today).
- Whitespace and comment nodes directly in the track are ignored.

## Ids (decision 8)

A page change to a live element's `id` (the attribute or `el.id`) is a request: the annotation keeps its values and takes the new id in the store. Removing the `id` attribute re-keys to the element's generated id. An `id` change on a pending or detached element changes its declaration only. The element is linked to its annotation, not to its current `id` attribute.

*My calls, from the reviews:*

- **Re-keys are applied at the flush, all together, and judged on the final list.** The id changes, removals and entries of one flush are one `store.update`. A framework that reuses nodes (index keys; delete item a of a, b, c) sets `N1.id = b`, N1's values, `N2.id = c`, N2's values, and removes N3, in one task: judged one at a time `b` and `c` would still be held; judged on the final list, N1's annotation becomes b, N2's becomes c, and c's old annotation leaves with N3. The number sets in that task are synchronous requests on the annotation each element is linked to (whose id changes at the flush), so a subscriber may see, until the flush, annotation `a` carrying b's values (documented with the "told twice" note under "Events").
- **Resolution in a flush, until stable:** first the removals (and moves out); then the re-keys of live elements (a re-key whose new id another live element keeps, after the other re-keys, is refused; when two re-keys ask for the same new id, the first element in DOM order takes it and the other is refused; a refused re-key can refuse another, so this repeats until nothing changes; a cycle a→b, b→a is valid); then the moves in and entries, in DOM order, each left waiting (by a read's flush) or refused (at the end of the task) when its id is held after the re-keys. Core's store throws for a repeated id in the whole list (`store.ts`), so nothing reaches `update` before this is stable.
- **A re-key still refused** at the end of the task warns once, and the element stays linked to its annotation under the old id (`annotationId` reports it). It asks again at every later flush while its `id` still differs from its annotation's, so it succeeds once the id is free. A live element moved to another track while its re-key is refused moves its annotation under the old id, and the request continues there.
- **Holders of an id after a flush** (the selection, a drag in progress, a `<daw-annotation-list>` text edit; the update event needs no rule, see "Events"): a holder keeps its id when the final list still holds it (node reuse stays with the item: index keys after the app swaps two items, the selection stays on the item the app selected); it follows a re-key only when its id is gone and its annotation was renamed (a true rename: the edit commits to the new id (a drag is cancelled instead, decision 9), and `daw-annotation-select` fires with the renamed annotation); when its id is gone and was not renamed, it is cleared or cancelled (the drag ends as a cancel, the edit is dropped, the selection clears).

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

A live element moved into another track moves its annotation there as it is (times, ticks, text, id): it leaves the old store and enters the new one in one step, whichever track flushes first, also when either track is out of the page (see "Entry", a move is recognised wherever it is seen).

If another element of the new track still holds the id at the end of the task, the move is refused (decision 5): the annotation leaves the old store (the element left it, as for a removal), and the element is detached in the new track with a warning, reading its declaration. Until then (a read in the same task) the element waits in the new track and its annotation stays in the old store.

This differs from the `<daw-clip>` precedent in one place, said in the docs: a refused `<daw-clip>` move leaves the element live, linked to its clip by id wherever it sits, while a refused `<daw-annotation>` move drops its annotation and the element reads its declaration.

An element removed in one task and appended to another track in a later task enters from its declaration (when the old track flushed in between, its annotation left as for a removal).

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

**A linked tick-based neighbour in a seconds-mode drag.** Today the drag writes the neighbour's seconds and the sweep puts them back (the neighbour never moves; the edges overlap). After: the drag writes the neighbour's TICKS (its seconds result converted with `_secondsToTicks`, rounded) with their derived seconds, and sets the dragged seconds edge to `_ticksToSeconds` of that rounded tick, so the two edges meet exactly (the #747 rule; otherwise up to half a tick apart: 20.8 ms at ppqn 24 and 60 bpm, over the 0.01 s link threshold, or overlapping). The clamp to the timeline's end comes after it. When no whole tick fits (past the timeline's end, with a tick longer than 0.1 s), the pair is left with a gap under one tick rather than an overlap, a zero-length annotation or a tick/seconds mismatch; such a gap can exceed the 0.01 s link threshold and unlink the pair. In a tick-mode drag the merge makes the edges meet too: every moved edge is rounded to a whole tick before it is converted (a linked seconds-based neighbour then gets exactly the dragged edge's seconds); a dragged edge stopped by a neighbour it did not carry is rounded toward its own annotation, so it never crosses it; and an edge the result left where it was is written back from the drag-start store values, not through a seconds→ticks→seconds round trip. (Today's code left up to half a tick between linked edges, overlaps at hard stops and one-ulp drift on unmoved edges: a reviewer's fuzz on #983, Task 4.) The timeline clamp only takes back what the rounding added: it never moves a dragged edge past the core's own result (an annotation past the timeline's end keeps the core's answer, #748).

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
- `track.annotationStore`: `{ getAnnotations, subscribe }` (typed `Pick<AnnotationStore, 'getAnnotations' | 'subscribe'>` with core's type, no new export). `getAnnotations()` flushes first and returns a frozen array of frozen annotations, the same array until the next change (*my call, P7*: core freezes only when a bundler defines `NODE_ENV`, so in an unbundled page a `push` on the store's own array would add an annotation with no element and no notification; the view keeps its own frozen copy per change).
- `track.annotationElements`: the child elements as today, sorted by their read `start`; it includes pending and detached elements, so it no longer pairs one to one with `track.annotations` (documented).
- The lane, the list, the selection methods (`selectNext` / `Previous` / `First` / `Last`), `playActive`, `moveStartBoundary` / `moveEndBoundary`, the drag's pointerdown and the list's row lookups work from `track.annotations`.
- `box-label="id"` shows an annotation's id unless it has the generated form (`annotation-` followed by a UUID), then its 1-based position.
- `activeAnnotationId` accepts an id the store holds (after a flush); the selection is cleared when its id is gone after a flush (see "Ids" for a re-key). "Gone" is judged after a whole flush, so a script re-render that replaces the children with new elements of the same ids (removals and entries in one flush) keeps the selection, as today.
- **Order:** the track's writes keep the store's array in start order.
- **Generated ids are not kept.** An element with no `id` attribute has a generated id that a reload does not keep; a page that wants the same ids across reloads gives its elements `id`s.

## Events

- `daw-annotation-update` (`{ annotationId }`) fires on the element when its annotation's live values change, whatever changed them (a page request, a drag move, a key, the sweep, a text edit). It bubbles and composes as today. *My call, P7:* in a microtask after a store change, the track compares the list by id with the list at its last dispatch (values: `start`, `end`, the ticks, `lines`; not object identity) and dispatches once per changed id on the element now linked to it; a re-keyed annotation is new under its new id and fires nothing (its values did not change), so there are no collected ids to rename. So `el.start = 1; el.end = 2` in one task gives one event (as Lit's `updated()` gives today), a drag move and its cancel in one task give none, and a listener that sets a property does not re-enter a store write inside a setter call. An entry fires nothing (today the first render fires nothing). A change to a pending or detached element's declaration fires nothing. Text changes fire it (today they did not). Subscribers of the store are told synchronously on every commit, so one task can tell them more than once ("told twice": a sweep after a request, a re-key at the flush after number sets).
- The editor's `AnnotationController` and `<daw-annotation-list>` subscribe to the store of each track they draw (unsubscribe when the track is dropped or they disconnect). The list's subtree `MutationObserver` goes; it re-renders on the track's `editable` through the track (`updated()` already asks the editor to redraw for `editable`; it tells its lists too, the mechanism is the builder's). The controller keeps its `MutationObserver` for removals of `<daw-annotation-track>` elements (nested ones included); it no longer needs it for `<daw-annotation>` removals.
- `daw-annotation-connected` stays (an announcement that the element connected); the editor no longer draws from it.

## What a page that reads the attributes does instead

Read `track.annotations` (or `annEl.start` / `end` / `toAnnotationData().lines`), subscribe with `track.annotationStore.subscribe`, save from `track.annotations`, and restore by rendering elements.

Two consequences the docs state for pages and frameworks:

- **The attributes are the declaration, like `defaultValue`: render them once and read live values from the store.** An app that copies the store into its own state and renders it back into `start` / `end` has two owners again: during a drag, move 1 gives s1 and the app stores s1; move 2 gives s2; the framework then commits `start=s1`, a request, and the annotation goes back to s1.
- **An element kept aside and put back later enters from its declaration.** Removed in one task and appended (to the same or another track) in a later task, it enters as the page wrote it: today the edits sat on the element and travelled with it. A move within one task, also through a fragment or a holding element, keeps them.
- **Serialising the markup no longer carries edits.** `track.cloneNode(true)`, `outerHTML` and `innerHTML` give the declaration (the attributes and text as the page wrote them), as a cloned `<input>` gives its `value` attribute, not what was typed. Save from `track.annotations`. None of the example pages read edited values back (`examples/dawcore-native/sonnet.html` only writes elements). The unit tests that assert on attributes or `textContent` after an edit (about 26 lines in dawcore's annotation tests; one e2e file touches `<daw-annotation>`) change to read the live properties, and gain an assertion that the attribute and text kept the page's declaration.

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

## Checked in Chromium (2026-12-01)

Headless Chromium 158.0.8127.18, Playwright script and pages run from `file://`; definitions registered by an inline classic script before the markup; a small local page the parser receives in one chunk (a network-chunked parse, with text split across packets, was not run). Run, not read.

| Premise | Result |
| --- | --- |
| Text an item has in `connectedCallback` while parsing | Empty (`""`) for both items, and for the list |
| At the microtask queued in `connectedCallback`, during parsing | The item's own text is still empty; the previous sibling item has its full text (`"one"` seen from the second item); `list.lastChild === this` is true each time; `list.nextSibling` is null at each item's checkpoint (the `<p>` is not parsed yet; no checkpoint between the last item's text and the `<p>` was probed) |
| `item.textContent = 'z'` after load | One record: `childList` on the item. `item.firstChild.data = 'y'`: one record: `characterData` on the text node |
| `takeRecords()` after a mutation, then a microtask and a task | The records come back (`characterData`); the observer's callback is NOT called |
| Element defined after parsing (module script), `connectedCallback` during the upgrade | Sees the full text (`"one"`, `"two"`) |

All five results match the expectations of the entry rule and the record types above.
