# Two views under one provider (#803)

Rulings 1-10 are at the top of issue #803. This file is the working design for the PR; it is removed before the merge. Revised after the design review (Fable, 2026-12-05) and the maintainer's answers to it.

## Owner table

| State | Stored where (after) | Who writes | Owner | How others change it |
| --- | --- | --- | --- | --- |
| The views' scrolling elements | The provider's registry (an ordered `Set<HTMLElement>` in a ref, `useScrollFollow`). Copies, all written by the same ref-callback chain and none written back: `WaveformFrame`'s `scrollAreaRef`; `useWaveformFrame`'s identity ref; `WaveformRoot`'s `scrollContainerElement` state (its own element, for width and the endless timeline); keys of the zoom recorder | Each view adds and removes only its own element, through `registerScrollContainer` | Each view owns its element; the registry is an index | `getScrollContainers()` |
| View numbers | The provider: `WeakMap<HTMLElement, number>` and a counter, in refs | `registerScrollContainer`, on an element's first registration only | The provider | `getViewNumber(element)` |
| Each view's `scrollLeft` | The DOM. Copies: the zoom recorder (`WeakMap<HTMLElement, number>`, feeds the zoom anchor's write back to the same element: existing behaviour, now per element); ui-components' `ViewportStore` and the endless timeline's right edge (one-way caches) | User; `centrePlayhead` and the zoom anchor (per registered view); annotation navigation (per element the hook is given); the recording example | The DOM, per element | — |
| The documents the views are in | Provider state `containerDocuments`, derived from the registry | `registerScrollContainer` and its removal, only when the set of documents changes | Derived | — |
| Spectrogram canvas registry | `SpectrogramProvider`: per clip, per view key, per channel; unfinished work per (clip, view) | `registerSpectrogramCanvas` / `unregisterSpectrogramCanvas` | The provider | The integration's two calls |

The only stored copy that feeds a write to its owner is the zoom recorder, as today.

**Renders (`react-best-practices`: `rerender-defer-reads`, `rerender-use-ref-transient-values`, `advanced-event-handler-refs`, `client-event-listeners`):** the registry, the numbers and the counter are refs, read on demand; a view registering or leaving changes no context value (`usePlaybackControls()` keeps its identity). `containerDocuments` is set only when the set of documents changes, and not called at all otherwise (a functional update returning the same value still renders the provider once). The animation loop iterates the `Set` itself (an internal `forEachScrollContainer`), with no array per frame. The view identity context never changes after mount. Listeners stay one set per document, passive.

## Public API

**browser, `usePlaybackControls()` (both providers):**

- Removed: `scrollContainerRef`, `setScrollContainer` (both on `main`: upgrade entry).
- `getScrollContainers(): readonly HTMLElement[]` — a frozen array, cached until the set changes; registration order.
- `registerScrollContainer(element: HTMLElement | null): (() => void) | undefined` — adds the element and returns its removal; `null` returns `undefined`. A valid React 19 ref callback. A removal takes the element out of the list at once and is settled a microtask later (ruling 10, revised): an element registered again before then (an inline callback's next render, StrictMode, a move) keeps its place and renders nothing. Registering an element that is registered keeps its place; a removal is idempotent. Stable identity.
- `getViewNumber(element: HTMLElement | null): number | undefined` — the number the provider gave the element when it first registered (1, 2, …, never reused, kept for the element's life, so an unstable callback keeps its number and an `<Activity>` reveal of the same element too); `undefined` for an element never registered with this provider, and for `null`. Stable identity.

**browser, `useAnnotationKeyboardControls`:** option `scrollContainerRef` replaced by `getScrollContainers?: () => readonly (HTMLElement | null)[]`, read through a latest-value ref written in a layout effect (an inline function does not rebuild the installed shortcuts). A navigation key (and the returned `select…` / `scrollToAnnotation`) scrolls the annotation into view in each returned element, judged per element; `null` entries are skipped. `<KeyboardShortcuts>` passes the provider's `getScrollContainers`.

**ui-components, `WaveformFrame`:** `scrollContainerRef?: (el: HTMLDivElement | null) => void | (() => void)`. When the prop returns a cleanup, the frame's ref callback returns a cleanup that clears `scrollAreaRef` and calls the prop's; a prop that returns nothing keeps today's call with `null` on detach.

**core:**

- `SpectrogramCanvasRegistration` gains `viewNumber?: number` and `getScrollContainer?: () => HTMLElement | null`. The getter is called by the provider at each pass (a canvas's state-carried values lag the view's ref by one render on mount); absent or returning `null` = `getScrollContainers()[0]`.
- `SpectrogramCanvasIdParts` gains `viewNumber?: number`. `buildSpectrogramCanvasId` appends `@${viewNumber}`; a `viewNumber` that is not a safe integer ≥ 1 is a `TypeError` (only plain JS or a wrong getter reaches it; the provider's numbers always pass). `parseSpectrogramCanvasId` reads `^(.+)-ch(\d+)-chunk(\d+)(?:@(\d+))?$` and returns `viewNumber` only when present. Ids without a view are unchanged; dawcore builds none with a view; the worker pool parses through core (a test with an `@` id).

**ui-components, `SpectrogramChannel`:** optional props `getViewNumber?: () => number | undefined` and `getScrollContainer?: () => HTMLElement | null`, both read when a canvas registers (through refs; a new getter identity registers nothing again). `undefined` from `getViewNumber` = an id without a view part. `SmartChannel` passes them through (`spectrogramGetViewNumber`, `spectrogramGetScrollContainer`).

## Inside the providers

- `useScrollFollow`: the `Set`, the numbers, `getScrollContainers` (cached frozen array), `registerScrollContainer`, `getViewNumber`, `forEachScrollContainer` (internal), `containerDocuments` (of the listed elements; `[pageDocument]` when empty, none on the server). A removal hides the element from the list at once and settles the registry and the documents in a microtask; a re-registration before then keeps the place (ruling 10, revised).
- The animation loops: `forEachScrollContainer((el) => centrePlayhead(el, …))`.
- `useZoomAnchor`: hover listeners in each document of `containerDocuments` (a hover is stored with the document it was heard in); the scroll recorder is a `WeakMap<HTMLElement, number>`; the layout effect anchors each registered element (the pointer counts only for the element under it). The committed-zoom ref is unchanged.
- browser's `useWaveformFrame`: one stable ref callback that writes the identity ref, calls the root's `onScrollContainer`, and returns `registerScrollContainer(el)` combined with `onScrollContainer(null)`.

## Spectrogram

- `useWaveformFrame` publishes `WaveformViewIdentityContext` (internal): `{ getViewNumber: () => getViewNumber(ref.current), getScrollContainer: () => ref.current }`, created once per view. `TrackRows` passes both to `SmartChannel`.
- `SpectrogramProvider` registry: `clipId → viewKey → { getScrollContainer?, channels: channel → entry }`, `viewKey = viewNumber ?? 0`. One render item per (clip, view), with that view's registered range and heights. The unfinished set is keyed by (clip, view key), and a track counts as "left unfinished" while any of its clips has an unfinished view. `getVisibleChunkRange` calls the view's getter, else / on `null` `getScrollContainers()[0]`.
- `unregisterSpectrogramCanvas(canvasId)` finds the view key from the parsed id.

## Behaviour table (trees)

| Tree | Before | After | Upgrade guide / guide |
| --- | --- | --- | --- |
| One view | follows, anchors | same; `getScrollContainers()[0]` | upgrade |
| Two views | only the last mounted follows; spectrogram in one | each follows in its own width; zoom anchors each (the hovered one on the pointer); spectrogram in both | — |
| One of two removed | nothing follows | the other follows | — |
| A view removed and restored (new element) | — | goes last; new number | guide |
| `<Activity>` hide/show | — | out of the registry while hidden (no follow, no anchor); goes last on the reveal; same number | upgrade, one line |
| StrictMode | — | order kept (`add A, add B, remove A, remove B, add A, add B`) | — |
| Hand-built view from ui-components' `WaveformFrame` | `setScrollContainer` | a `scrollContainerRef` returning `registerScrollContainer(el)`; spectrogram rows get `getViewNumber` / `getScrollContainer` | upgrade + `composing-the-view.md` |
| Hand-built view with an unstable callback | — | keeps its place and number; no provider render (removal settled a microtask later) | — |
| Two hand-built views whose rows pass no `getViewNumber` | — | same canvas ids, spectrogram in one only (as today) | guide |
| One element registered by two callers | — | one entry; the first removal removes it for both | — |
| App with `identifierPrefix` | — | unaffected (no `useId()` in ids) | — |
| Leftover `scrollContainerRef.current` / `setScrollContainer(el)` | — | `TypeError` in app code (TS catches it) | upgrade |
| `useAnnotationKeyboardControls({ scrollContainerRef })` leftover | scrolled | option ignored, nothing scrolls | upgrade |
| Custom `SpectrogramIntegration` | — | may receive `viewNumber` / `getScrollContainer`, ids ending `@N` | changeset |

## Example page

`/examples/multiple-views`: spectrogram tracks under one `WebAudioProvider`; view 1 composed from browser's parts under `WaveformRoot`; view 2 hand-built from ui-components' `WaveformFrame` (its `ScrollViewportProvider` is built in; timescale; `PlayheadWithMarker` or `registerFrameCallback` for a playhead that moves; click to seek; `SpectrogramChannel` rows with `getViewNumber` / `getScrollContainer`) at another row height; a button that removes and restores view 1. Social image `img/social/example-multiple-views.png`. Seven places (root `CLAUDE.md`). e2e: follow in both, removal, spectrogram pixels in both, zoom anchor in both.

## Doc surface

- `upgrading.md`: a new entry for the scroll value (`getScrollContainers`, `registerScrollContainer`, `getViewNumber`), one for the annotation option; the old tables of the provider-split entries; the older sentence at `:1952` ("follows the root that mounted last").
- `composing-the-view.md`: the "Two limits … #803" section (`:245-248`, `:313`) becomes the guide for several views and for a hand-built view (the ref callback, view numbers, spectrogram rows).
- `llm-reference.md` (`:3294` the limits, `:3726-3733` the registration and `SpectrogramChannel` props, the `PlaybackControls` interface), `hooks.md`, `web-audio-provider.md`, `media-element-provider.md`, `media-element-playout.md`, the annotations guide, `llms.txt`.
- Package notes: browser `notes/contexts.md`, `notes/provider-internals.md`, `notes/view-parts.md:97`, `notes/playback-and-engine.md:132`; spectrogram `CLAUDE.md`; core `README.md:17,55` and `CLAUDE.md:34`; ui-components `CLAUDE.md:205`; `PROJECT_STRUCTURE.md`; root README demo table.
- Pending changesets whose text becomes wrong: `.changeset/view-options.md:22`, `.changeset/shared-hooks-and-controls.md` (both in `pre.json`: the edit corrects the stable changelog only). New changeset: browser, core, ui-components, spectrogram.
