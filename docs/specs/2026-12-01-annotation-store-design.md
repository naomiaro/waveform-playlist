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
| an annotation (`id`, `start`, `end`, `startTick?`, `endTick?`, `lines`) | the track's `AnnotationStore` (core, `createAnnotationStore`) | the `<daw-annotation-track>`'s store | `store.update` / `store.set`, called by the track (entry, page requests, removals), the drag handler, the boundary methods, the list's text edit, the editor's tempo sweep, and the page itself through `track.annotationStore` |
| the seconds of a tick-based annotation in an editor | the store's `start` / `end` of that annotation | derived from its ticks by the editor's tempo; written into the store only by the sweep | nobody else: a seconds request is refused in an editor (decision 7); a page `store.set` that disagrees is corrected by the next sweep |
| the declaration | the `<daw-annotation>` attributes and text | the page | the page only; the library never writes them |
| selection | `track._activeAnnotationId` | the track | `track.activeAnnotationId = id`; the list reads `track.activeAnnotationId` when it draws (its `_activeId` mirror is removed, found on the way) |

Nothing else stores an annotation's values. A drag's snapshot is a gesture's saved start (put back on cancel), not a second owner.

## Decisions (maintainer, 2026-12-01)

1. **Owner (a):** each `<daw-annotation-track>` owns one core `AnnotationStore`, made with the element and kept for its life (as `<daw-editor>` keeps its arrangement across a reparent). Not one store per editor: a `<daw-annotation-list>` over a track outside any editor works today for text edits, and lanes are drawn per track.
2. **A page change to a live annotation's text content is a request**, as an attribute change is.
3. **Store access: a read-only getter.** `track.annotationStore` returns the track's own store. The page reads, subscribes, and may call `set` / `update`; an annotation the store holds with no element is drawn and handled like any other; an element whose annotation the store no longer holds is detached. No setter for a handed-in store in this PR.
4. **No undo**, as today in both editors.
5. **A refused move leaves the annotation in the old store** (see "Moves").
6. **An element links to an annotation of its id that no element holds**, and the store's values win (see "Linking").
7. **In an editor, setting the seconds of a live tick-based annotation is refused with a warning**; outside an editor it is a request (see "Ticks").
8. **A page change to a live element's `id` is a re-key request** (see "Ids").

## Native precedents

- `<input value>` / `input.value`: the attribute is the default, the property is live, setting the property never writes the attribute. `<daw-annotation start>` / `annEl.start`.
- `<track>` in `<video>`: removing the element removes what it declared; moving it moves it. Removing a `<daw-annotation>` removes its annotation; moving it into another track moves the annotation.
- Custom states for runtime flags: `:state(detached)`, never an attribute.

## Who enters the children: the track

*My call, from the review (findings 4, 10, 12).* The track enters its children, not each child on its own timer:

- **On connect** (and when it is defined after its children: its `connectedCallback` runs then) the track reads its `:scope > daw-annotation` children.
- **A `MutationObserver` on the track for its whole life** (`childList`, `characterData`, `attributes` filtered to `id`, `subtree: true`), created with the element and never disconnected, sees additions, removals, text changes and id changes, also while the track is out of the page. Nothing is re-read by a diff on reconnect.
- **Entry from a declaration waits one task**, one timer per track, and enters every waiting child in ONE `store.update` (5,000 single inserts took 575 ms in the reviewer's probe; one update of 5,000 took 1 ms). When the definitions are registered before parsing, a child's `connectedCallback` runs before the parser adds its text; the wait makes the text part of the entry.
- **Every read and method of the track and of its elements first flushes** what is waiting: the observer's records (`takeRecords()`) and the waiting entries, synchronously. So `track.appendChild(a); track.activeAnnotationId = a.annotationId` selects as today, `el.textContent = 'x'; el.toAnnotationData().lines` reads `['x']`, and a track built with `createElement` lists its children before it is in the document, as today. (During parsing a page script reading a half-parsed element gets the text parsed so far; that is the native behaviour of any read then.)
- **A move of a live element** into another track is entered synchronously from the element's `connectedCallback` / `connectedMoveCallback` (see "Moves"), so it can take its live values from the old store before the old track's observer removes them.

## The element states

| State | When | `annotationId`, `start`, `end`, `startTick`, `endTick`, `toAnnotationData()` | A property set / attribute change / text change |
| --- | --- | --- | --- |
| **pending** | Not a direct child of a defined `<daw-annotation-track>` | The declaration (`annotationId`: the `id` attribute, else its generated id) | Changes the declaration: what it enters with |
| **live** | Its track's store holds the annotation it is linked to | The store (`annotationId`: the id of its annotation) | A request to the store, synchronous for properties and attributes, at the next flush for text (a read flushes first); the attribute and text keep what the page wrote; a refused value (the #980 rules, decision 7) changes nothing |
| **detached** | A direct child of a track, linked to no annotation of that store: refused at entry (another element holds its id), refused on a move, or its annotation removed by the page through `track.annotationStore` | The declaration | Changes the declaration only, one warning per element; `:state(detached)` (guarded `attachInternals`, as `<daw-clip>`) |

### Linking (decision 6)

Linking is by id, at most one element per annotation. An element that enters a track whose store holds its id, on an annotation no element is linked to, links to it: it is live and the store's values win over its declaration (a page that restores with `track.annotationStore.set(saved)` before the elements enter gets the saved values; an element moved back to the track it was refused from gets its annotation back). It is refused (detached, one warning) only when another element of the track is linked to that id. A detached element becomes live again when the store holds its id and no other element is linked to it; it is not re-entered from its declaration by itself (the `<daw-clip>` rule). Removing and re-adding the element enters it again. *My call:* when several detached elements of one track could link to an id that comes back, the first in DOM order links.

**Restore needs the page's ids.** An element with no `id` attribute has a generated id (`annotation-<uuid>`) that a reload does not keep, so a saved list links back only to elements with an `id`. `set(saved)` before entry then adds the saved annotations beside the entered ones; after entry it detaches every element without an `id` (with a warning each). The docs say so, with the restore example using `id`s.

### Ids (decision 8)

A page change to a live element's `id` (the attribute or `el.id`) is a request: the annotation keeps its values and takes the new id in the store; the selection follows when it was on that annotation. Refused with a warning when another annotation of the store has the new id (the element stays linked to its annotation under the old id; `annotationId` reports the old id). Removing the `id` attribute re-keys to the element's generated id. An `id` change on a pending or detached element changes its declaration only. A framework that reuses nodes (index keys) keeps ids and values together: it sets the new `id`, then `start`, `end` and the text, each a request on the same annotation.

## What the page does, and what follows

| The page… | Result |
| --- | --- |
| parses or appends a `<daw-annotation>` inside a track | It enters the store from its declaration (times, ticks, text, id) in start order, at the track's next flush; or links (decision 6); or is refused |
| sets `start` / `end` / `startTick` / `endTick` on a live element (attribute or property) | A request: the store's annotation changes and the list is kept in start order. A property set writes NO attribute (today it reflects). Overlaps are not checked (as today; #960) |
| changes a live element's text content | A request: the store's `lines` become the new text (split on `\n`, trimmed, as `toAnnotationData` does today) |
| changes a live element's `id` | A re-key request (see "Ids") |
| removes a live element, or moves it out of every track | The annotation it is linked to leaves the store. Removing a pending or detached element changes nothing in a store (after a refused move the annotation it had stays in the old store, with no element: decision 5; the page removes it through that track's `annotationStore`) |
| moves a live element within its own track (`appendChild` of a child, `moveBefore()`) | No change (the order is the store's start order) |
| moves a live element into another track (`appendChild`, `insertBefore`, `moveBefore()`) | See "Moves" |
| removes the `<daw-annotation-track>`, or reparents it | The track keeps its store, and its observer keeps running: a child added, removed or changed while the track is out of the page applies as usual. Its lane leaves the editor and comes back with it |
| calls `track.annotationStore.set` / `update` | The change is checked (see "Writes through the store"); then the lane and the list redraw, and the elements follow by id (live or detached) |

### Moves

A live element moved into another track enters it synchronously from its `connectedCallback` / `connectedMoveCallback`: it still finds its annotation in the old store, takes its live values (times, ticks, text) and removes it there in the same call. The old track's observer later sees the element gone and finds nothing to remove. If the new store holds the id and another element there is linked to it, the move is refused: the annotation stays in the old store with no element (decision 5), and the element is detached in the new track with a warning. The old track's observer must not remove that annotation (the element left it by a refused move, not by a removal; how it tells them apart is the builder's call).

This differs from the `<daw-clip>` precedent in two places, both said in the docs: a refused `<daw-clip>` move leaves the element live, linked to its clip by id wherever it sits, while a refused `<daw-annotation>` is detached and reads its declaration (its `start` can change); and a `<daw-clip>` moved into a pending track keeps its values, while a `<daw-annotation>` moved into a track that is out of the page gets no `connectedCallback`, so its annotation leaves the old store (the old track's observer) and it enters the new track from its declaration.

An element removed in one task and appended to another track in a later task enters from its declaration.

## Writes through the store

*My call, from the review (finding 5).* A page write through `track.annotationStore` is checked as the element's requests are: the track creates its store with `beforeChange`, which throws a `TypeError` (and the store keeps its value, as `createAnnotationStore` already does for a missing `start` / `end` or a repeated id) for an annotation that has a `start` or `end` the #980 rules refuse (negative, not finite), an `end` before its `start`, a tick that is not a whole number of 0 or more, or no `lines` array of strings. A lone tick is allowed (as for the element). Overlaps are not checked (#960).

`track.annotations` returns fresh copies (`{ ...a, lines: [...a.lines] }`), mutable as today; the store's own objects are frozen outside production builds. The `daw-annotation-select` detail is such a copy too.

## Edits made by the library

| Edit | Today | After |
| --- | --- | --- |
| edge drag (each pointer move, computed from the drag-start snapshot) | element writes via `applyBoundaryResults` / `applyTickBoundaryResults` | one `store.update` per move (see below) |
| drag cancel (Escape, `pointercancel`, editor disconnect) | element writes of the snapshot | one `store.update` putting back the edge fields of every annotation the drag touched |
| `moveStartBoundary` / `moveEndBoundary` (and the keys) | element writes | one `store.update` |
| list text edit (`_commitEdit`) | `el.textContent = …` | `store.update` of that annotation's `lines`; the element's text is not touched |
| tempo sweep for tick-based annotations | `el.start = …` / `el.end = …` | one `store.update` of the seconds of every tick-based annotation whose seconds differ; nothing when none differ |

**Drag merge.** *My call, corrected by the review (finding 2).* The drag keeps the set of annotations it has touched. Each move computes the edges from the snapshot (as today) and writes, for every annotation in that set or changed by this move's result, the edge fields (`start` / `end`, or the ticks and their derived seconds) that differ from the current store; other fields and other annotations keep what is in the store, so a page's write during a drag (a text change, another annotation) is not overwritten. A move back to the starting point therefore writes the snapshot values back. A cancel puts back the edge fields of the touched set. If the page removes the dragged annotation during the drag, the drag ends as a cancel, with nothing to put back for the removed one.

**The sweep's triggers.** *My call, from the review (finding 7).* The editor's `AnnotationController` subscribes to the store of each track it draws; the sweep runs after every store change of those tracks (it writes only when a value differs, so its own write ends the loop: the reviewer's probe showed an `update` from inside a notification works, later subscribers told twice with the final list), when a track is registered, when the engine's `bpm` changes (as today), and when `ppqn` or the tempo callbacks change (not triggers today: a tick-based annotation kept old seconds until the next annotation event).

## Ticks

- The store holds what the element requests, a lone tick too (`AnnotationData.startTick` / `endTick` are optional); an annotation is tick-based iff it has both, as today. Setting `startTick` then `endTick` on a live seconds-based annotation makes it tick-based at the second set; the half state warns once per element, as today. `track.annotations` can now carry a lone tick (today `toAnnotationData` drops it). *My call.*
- Clearing a tick (`startTick = null`, or removing the attribute) on a live tick-based annotation removes it from the store's annotation: the annotation is seconds-based from its current seconds. *My call.*
- **Decision 7:** in an editor, setting the seconds (`start` / `end`, attribute or property) of a live tick-based annotation is refused with a warning that names `startTick` / `endTick`: the ticks place it. Outside an editor nothing derives the seconds, so the set is a request like for a seconds-based annotation; the sweep derives them again when the track's lane is drawn by an editor. Today the value was written and then overwritten by the next sweep.
- Tick-based annotations outside an editor keep the seconds they have (their declaration's, or a page request's), as today.

## Reading

- `annEl.annotationId`, `start`, `end`, `startTick`, `endTick`, `isTickBased`, `toAnnotationData()`: from the store when live, from the declaration otherwise (the states table).
- `track.annotations`: the store's list as fresh copies, in start order.
- `track.annotationElements`: the child elements as today, sorted by their read `start`; it includes pending and detached elements, so it no longer pairs one to one with `track.annotations` (documented).
- `track.annotationStore`: the store (read-only property).
- The lane, the list, the selection methods (`selectNext` / `Previous` / `First` / `Last`), `playActive`, `moveStartBoundary` / `moveEndBoundary`, the drag's pointerdown and the list's row lookups work from `track.annotations` (the store), so annotations with no element are drawn, selectable by keys and clicks, playable and editable.
- `box-label="id"` shows an annotation's id unless it has the generated form (`annotation-` followed by a UUID), then its 1-based position.
- `activeAnnotationId` accepts an id the store holds; the selection is cleared when its annotation leaves the store (a re-key moves it, see "Ids").
- **Order.** *My call.* The track's own writes (entry, requests, drags, keys, the sweep, the list's text edit) write the whole list sorted by `start`. A page's `set` / `update` of an unsorted list is not written back sorted (no second write after the page's); `track.annotations`, the drawing and the boundary math sort their copy; the next write by the track sorts the stored list.

## Events

- `daw-annotation-update` (`{ annotationId }`) fires when an annotation's live values change, whatever changed them (a page request, a drag move, a key, the sweep, a text edit, a page `store.set` / `update`): dispatched on the annotation's live element, or on the track for an annotation with no element. It bubbles and composes as today. *My call:* the track compares values (`start`, `end`, the ticks, `lines`), not object identity, so a `store.set` of equal values fires nothing; and it is batched: the ids are collected from the store's notifications and dispatched once per id in a microtask, so `el.start = 1; el.end = 2` in one task gives one event (as Lit's `updated()` gives today), a drag move and its cancel in one task give none, and a listener that sets a property does not re-enter `store.update` inside a setter call. An entry from a declaration fires nothing (today the first render fires nothing). A change to a pending or detached element's declaration fires nothing. Text changes fire it (today they did not).
- The editor's `AnnotationController` and `<daw-annotation-list>` subscribe to the store of each track they draw (unsubscribe when the track is dropped or they disconnect). The list's subtree `MutationObserver` goes; it re-renders on the track's `editable` through the track (`updated()` already asks the editor to redraw for `editable`; it tells its lists too, the mechanism is the builder's), not through an observer of the track's attributes. The controller keeps its `MutationObserver` for removals of `<daw-annotation-track>` elements (nested ones included); it no longer needs it for `<daw-annotation>` removals.
- `daw-annotation-connected` stays (an announcement that the element connected); the editor no longer draws from it.

## What a page that reads the attributes does instead

Read `track.annotations` (or `annEl.start` / `end` / `toAnnotationData().lines`), subscribe with `track.annotationStore.subscribe`, and save from the store (with page `id`s, to restore). None of the example pages read edited values back (`examples/dawcore-native/sonnet.html` only writes elements). The unit tests that assert on attributes or `textContent` after an edit (about 26 lines in dawcore's annotation tests; one e2e file touches `<daw-annotation>`) change to read the live properties, and gain an assertion that the attribute and text kept the page's declaration.

## Constraints

- No attribute, no text, no `style` is written by the library on any annotation element (#976).
- No cross-package re-export: dawcore imports `createAnnotationStore` / `AnnotationStore` from `@waveform-playlist/core`; `track.annotationStore`'s type is core's.
- **dawcore's core peer floor rises:** the store is in core from `13.0.0-next.2` (the release commit 8314563c is the first after #898, 7e843a07); `@dawcore/components` declares `>=12.7.0 || >=13.0.0-0`, and 12.x has no store. The plan reads `origin/dev`'s manifests and `npm view` (root `CLAUDE.md`, "Publishing Convention") and checks what else dawcore already imports from core before naming the floor.
- The #980 number rules stay for the element and apply to store writes (see "Writes through the store").
- dawcore is zerover: the changeset is `patch` for `@dawcore/components`. The element behaviour is on `main` (0.0.38), so the changeset says what changed for a page.

## Non-goals

- Undo of annotation edits (decision 4).
- A handed-in store (`track.annotationStore = other`).
- Overlap validation of the store (#960).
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

## Left to the builder

How the element finds its track (its `parentElement` when that is a defined `<daw-annotation-track>`); the internal track ↔ element link and how the old track tells a refused move from a removal; how the track tells its lists to redraw on `editable`; the shape of the flush; how the tests are reorganised.
