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
| id | `id` attribute, else a generated `annotation-<uuid>` per element | the page | the DOM |
| order | derived: `annotationElements` sorts by `start` | — | derived |
| selection | `track._activeAnnotationId` | the track | the track (unchanged) |
| playing highlight | `AnnotationController._playingIds`, the list's `_playingId` | derived from time updates | view state (unchanged) |

After this change:

| State | Stored where | Owner | How others change it |
| --- | --- | --- | --- |
| an annotation (`id`, `start`, `end`, `startTick?`, `endTick?`, `lines`) | the track's `AnnotationStore` (core, `createAnnotationStore`) | the `<daw-annotation-track>`'s store | `store.update` / `store.set`, called by the track (entry, page requests, removals), the drag handler, the boundary methods, the list's text edit, the editor's tempo sweep, and the page itself through `track.annotationStore` |
| the declaration | the `<daw-annotation>` attributes and text | the page | the page only; the library never writes them |

Nothing else stores an annotation's values. The drag's snapshot is a gesture's saved start (restored into the store on cancel), not a second owner.

## Decisions (maintainer, 2026-12-01)

1. **Owner (a):** each `<daw-annotation-track>` owns one core `AnnotationStore`, made with the element and kept for its life (as `<daw-editor>` keeps its arrangement across a reparent). Not one store per editor: a `<daw-annotation-list>` over a track outside any editor works today for text edits, and lanes are drawn per track.
2. **A page change to a live annotation's text content is a request**, as an attribute change is: the store's `lines` follow the new text.
3. **Store access: a read-only getter.** `track.annotationStore` returns the track's own store. The page reads, subscribes, and may call `set` / `update`; an annotation the store holds with no element is drawn like any other; an element whose id the store no longer holds is detached. No setter for a handed-in store (no `srcObject` analogue) in this PR.
4. **No undo**, as today in both editors. Not in this PR.
5. **A refused move leaves the annotation in the old store** (see "Moves").
6. **An element links to an annotation of its id that no element holds**, and the store's values win (see "Linking").
7. **Setting the seconds of a live tick-based annotation is refused with a warning** (see "Ticks").

## Native precedents

- `<input value>` / `input.value`: the attribute is the default, the property is live, setting the property never writes the attribute. `<daw-annotation start>` / `annEl.start`.
- `<track>` in `<video>`: removing the element removes what it declared; moving it moves it. Removing a `<daw-annotation>` removes its annotation; moving it into another track moves the annotation.
- Custom states for runtime flags: `:state(detached)`, never an attribute.

## The element states

An annotation element is linked to its annotation by id (the annotation id it entered with).

| State | When | Properties read (`start`, `end`, `startTick`, `endTick`, `lines` / text) | A property set / attribute change / text change |
| --- | --- | --- | --- |
| **pending** | Not a direct child of a `<daw-annotation-track>`, or its track is not defined yet | The declaration | Changes the declaration: what it enters with |
| **live** | Its track's store holds its id, and the element entered that store | The store | A request to the store (`store.update`), synchronous; the attribute and text keep what the page wrote; a refused value (the #980 rules) changes nothing |
| **detached** | It is a direct child of a track whose store does not hold its id (refused at entry for a duplicate id; removed by the page through `track.annotationStore`) | The declaration | Changes the declaration only, with one warning per element; `:state(detached)` (guarded `attachInternals`, as `<daw-clip>`) |

**Linking is by id, one element per annotation (maintainer, 2026-12-01).** An element that enters a track whose store already holds its id, on an annotation that no element is linked to, links to that annotation: it is live, and the store's values win over its declaration (a page that restores with `track.annotationStore.set(saved)` before the elements enter gets the saved values; an element moved back to the track it was refused from gets its annotation back). It is refused (detached, one warning) only when another element of the track is already linked to that id. A detached element becomes live again when the store holds its id and no other element is linked to it (the page put an annotation with that id back through the store); it is not re-entered from its declaration by itself (the `<daw-clip>` rule: a refused element never enters on its own). Removing and re-adding the element enters it again.

*My call:* when several detached elements of one track could link to the same id that comes back, the first in DOM order links; the others stay detached.

## What the page does, and what follows

| The page… | Result |
| --- | --- |
| parses or appends a `<daw-annotation>` inside a track | It enters the store from its declaration (times, ticks, text, id), placed in start order. An id the store already holds: linked to that annotation when no element is, refused (one warning, detached) when another element is (see "Linking" above) |
| sets `start` / `end` / `startTick` / `endTick` on a live element (attribute or property) | A request: the store's annotation changes; the list is re-sorted by `start` when the change moves it past a neighbour. The property set writes NO attribute (today it reflects). Overlaps are not checked (as today; #960) |
| changes a live element's text content | A request: the store's `lines` become the new text (split on `\n`, trimmed, as `toAnnotationData` does today) |
| removes the element, or moves it out of every track | Its annotation leaves the store |
| moves it into another track (`appendChild`, `insertBefore`, `moveBefore()`) | Its annotation leaves the old store and enters the new one AS IT IS (live times, ticks, text), not from the declaration. An id the new store already holds: see "Moves" below |
| removes the `<daw-annotation-track>`, or reparents it | The track keeps its store; its lane leaves the editor and comes back with it. Children removed or added while the track was out of the page are applied when it reconnects (it reads its children again, as `<daw-editor>` does) |
| changes the `id` attribute of a live element | Nothing live: the element keeps the id it entered with (the annotation's identity in the store) |
| calls `track.annotationStore.set` / `update` | The lane and the list redraw; elements follow (live or detached by id); annotations with no element are drawn and are selectable, playable and editable like any other |

### Moves

A move is a removal and an addition. An element that is live in another track's store enters its new track synchronously from its `connectedCallback` / `connectedMoveCallback`; the old track sees the removal later, from its `MutationObserver`. So at entry the element still finds its annotation in the old store and takes its live data from there, and removes it there in the same call.

*My call, from the builder check:* an element that is NOT live anywhere (a new element, or one parsed from the page) enters a task later, as `daw-annotation-connected` is deferred today (`setTimeout`). When the definitions are registered before parsing, `connectedCallback` runs before the parser has added the element's text; a synchronous entry would enter with empty text and then turn the arriving text into a request and an update event per annotation at page load. Until it enters, the element is pending and reads its declaration.

If the new store already holds the id and another element there is linked to it, the move is refused: the annotation stays in the old store (where nothing draws an element for it any more; it remains an annotation with no element, which decision 3 allows) and the element is detached in the new track with a warning (maintainer, 2026-12-01: the annotation stays in the old store). When the old track's observer later sees the element gone, it does not remove that annotation: the element did not leave the old track's annotation by removal, it was refused elsewhere. *(How the old track tells this case from a plain removal is the builder's call.)*

An element removed in one task and appended to another track in a later task enters from its declaration (its annotation left the old store when the old track's observer ran).

## Edits made by the library

| Edit | Today | After |
| --- | --- | --- |
| edge drag (each pointer move, from the drag-start snapshot) | element writes via `applyBoundaryResults` / `applyTickBoundaryResults` | one `store.update` per move, computing the next list from the snapshot (the two functions become pure: `(current, results) => next`, id-resolved as today, #609) |
| drag cancel (Escape, `pointercancel`, editor disconnect) | element writes of the snapshot | one `store.update` back to the snapshot values for the annotations the drag changed |
| `moveStartBoundary` / `moveEndBoundary` (and the keys) | element writes | one `store.update` |
| list text edit (`_commitEdit`) | `el.textContent = …` | `store.update` of that annotation's `lines`; the element's text is not touched |
| tempo sweep for tick-based annotations | `el.start = …` / `el.end = …` | `store.update` of the seconds of every tick-based annotation whose seconds changed, in one call; nothing when none changed |

Tick-based annotations outside an editor keep the seconds their declaration gave (no tempo to derive from), as today.

*My call, from the builder check:* a drag or a boundary method computes the edge values from its snapshot (as today), but merges into the CURRENT store only the edge fields (`start` / `end`, or the ticks and their derived seconds) of the annotations whose edges the math changed; other fields, and other annotations, keep what is in the store, so a page's write during a drag (a text change, another annotation) is not overwritten. A cancel puts back only the edge fields of the annotations the drag changed. If the page removes the dragged annotation during the drag, the drag ends (as a cancel, with nothing to put back for it).

### Ticks

- The store holds what the element requests, a lone tick too (`AnnotationData.startTick` / `endTick` are optional); an annotation is tick-based iff it has both, as today. *My call:* setting `startTick` then `endTick` on a live seconds-based annotation makes it tick-based at the second set; the half state warns once per element, as today.
- Clearing a tick (`startTick = null`, or removing the attribute) on a live tick-based annotation removes it from the store's annotation: the annotation is seconds-based from its current seconds. *My call.*
- **Setting the seconds (`start` / `end`, attribute or property) of a live tick-based annotation is refused with a warning (maintainer, 2026-12-01):** the ticks place it; the warning names `startTick` / `endTick`. Today the value was written and then overwritten by the next tempo sweep.

## Reading

- `annEl.start`, `end`, `startTick`, `endTick`: live from the store when live; the declaration otherwise. `annEl.isTickBased` and `toAnnotationData()` follow the same rule.
- `track.annotations`: the store's list (a fresh `AnnotationData[]` copy, keeping today's type), in start order. *My call:* the track's own writes (entry, requests, drags, keys, the sweep, the list's text edit) keep the store's array in start order; a page's `set` / `update` of an unsorted list is not written back sorted (no second write after the page's), and `track.annotations`, the drawing and the boundary math sort their copy. So `annotationStore.getAnnotations()` can differ from `track.annotations` in order only after a page wrote an unsorted list.
- `track.annotationElements`: unchanged meaning (the child elements, sorted by their read `start`).
- `track.annotationStore`: the store (read-only property).
- The lane and the list draw from `track.annotations` (the store), not from the elements, so annotations with no element are drawn. `box-label="id"` shows an annotation's id when the page gave one (an `id` attribute, or an id in a list set through the store), else its 1-based position; the generated ids are not shown. *Builder's call how to tell them apart.*
- Selection: `activeAnnotationId` accepts an id the store holds (today: an element's id); the "clear selection when the active one goes" rule follows the store.

## Events

- `daw-annotation-update` (`{ annotationId }`) fires when an annotation's live values change, whatever changed them (a page request, a drag move, a key, the tempo sweep, a text edit, a page `store.update`): dispatched on the annotation's live element, or on the track for an annotation with no element. It bubbles and composes as today. *My call, from the builder check:* it is batched as today, not dispatched from inside the store's synchronous notification: the track collects the ids whose annotation object changed and dispatches once per id in a microtask, so `el.start = 1; el.end = 2` in one task gives one event (as Lit's `updated()` gives today), a `store.set` that changes 50 annotations gives 50, and a listener that sets a property does not re-enter `store.update` inside the setter call. Nothing fires for an entry from the declaration (today the first render fires nothing). It no longer fires for a change to a pending or detached element's declaration. Today it fires on attribute changes only after the first render, and not for text; text changes now fire it too.
- The editor's `AnnotationController` and `<daw-annotation-list>` subscribe to the store of each track they draw (unsubscribe when the track is dropped or they disconnect), instead of listening for `daw-annotation-update` and watching the track's subtree with a `MutationObserver`.
- `daw-annotation-connected` stays (an announcement that the element connected), but the editor no longer needs it for drawing.

## What a page that reads the attributes does instead

Read `track.annotations` (or `annEl.start` / `end` / `textContent` → `annEl.toAnnotationData().lines`), subscribe with `track.annotationStore.subscribe`, and save from the store. None of the example pages read edited values back (`examples/dawcore-native/sonnet.html` only writes elements). The tests that assert on attributes or `textContent` after an edit (about 32 assertions in `packages/dawcore/src/__tests__` and `e2e/`) change to read the live properties, and gain an assertion that the attribute kept the page's text.

## Constraints

- No attribute, no text, no `style` is written by the library on any annotation element (#976).
- No cross-package re-export: dawcore imports `createAnnotationStore` / `AnnotationStore` from `@waveform-playlist/core` (already a peer); `track.annotationStore`'s type is core's.
- The #980 number rules stay: a refused value warns and changes nothing, also for a live element.
- dawcore is zerover: the changeset is `patch` for `@dawcore/components`. The element behaviour is on `main` (0.0.38), so the changeset text says what changed for a page.

## Non-goals

- Undo of annotation edits (decision 4).
- A handed-in store (`track.annotationStore = other`).
- Overlap or order validation of the store (#960).
- `<daw-player>` hosting annotations (#477).
- Annotations in a shadow root other than the track's own light DOM (#978).

## Docs to change

`packages/dawcore/COMPONENTS.md` (`<daw-annotation-track>`, `<daw-annotation>`, `<daw-annotation-list>`), `docs/specs/web-components-migration.md` (the annotation section's "edits … update the shared `<daw-annotation>` attributes", the lifecycle section gets the annotation states and rows), `packages/dawcore/CLAUDE.md` / `notes/elements.md` (element entries), `website/static/llms.txt` ("reflected `start`/`end`"), the JSDoc of the three elements, and the code comments that say the attributes "ARE the single source of truth".

## Approaches considered

- **(a) A store per `<daw-annotation-track>`** — chosen.
- (b) One store per editor for all lanes — a list over a track outside an editor has no owner; lanes are per track anyway.
- (c) Keep the DOM as the store, documented as the exception — the rule would keep an exception, and a framework that renders the children fights the writes.

## Left to the builder

How the element finds its track (its `parentElement` when that is a `<daw-annotation-track>`, guarded for an undefined track); the shape of the internal track ↔ element link; how generated ids are told from page ids for `box-label="id"`; how the tests are reorganised.
