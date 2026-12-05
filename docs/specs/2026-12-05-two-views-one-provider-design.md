# Two views under one provider (#803)

Rulings 1-8 are at the top of issue #803. This file is the working design for the PR; it is removed before the merge.

## Owner table

| State | Stored where (after) | Who writes | Owner | How others change it |
| --- | --- | --- | --- | --- |
| The views' scrolling elements | The provider's view registry (an ordered `Set<HTMLElement>` inside `useScrollFollow`), plus each `WaveformRoot`'s own element state (its own element only, for width and the endless timeline) | Each view adds and removes only its own element, through `registerScrollContainer` | Each view owns its element; the registry is an index nothing writes back to | Readers call `getScrollContainers()` |
| Each view's `scrollLeft` | The DOM | User; `centrePlayhead` and the zoom anchor (once per registered view); annotation navigation (once per view); the recording example | The DOM, per element | — |
| The documents the views are in | Derived from the registry (state: a version that changes when the set of documents changes) | `registerScrollContainer` and its removal | Derived | — |
| Spectrogram canvas registry | `SpectrogramProvider`: per clip, per view key, per channel | `registerSpectrogramCanvas` / `unregisterSpectrogramCanvas` | The provider | Through the integration's two calls |

No row has two places.

**Renders (react-best-practices `rerender-defer-reads`, `rerender-use-ref-transient-values`):** the registry is a ref-held `Set`, read on demand; a view registering or leaving changes no context value (`usePlaybackControls()` keeps its identity). The one state is `containerDocuments`, set only when the set of documents changes. The view identity context never changes after mount.

## Public API

**browser, `usePlaybackControls()` (both providers):**

- Removed: `scrollContainerRef`, `setScrollContainer` (both on `main`: upgrade entry).
- Added: `getScrollContainers(): readonly HTMLElement[]` — a new frozen array each call, registration order.
- Added: `registerScrollContainer(element: HTMLElement | null): (() => void) | undefined` — adds the element, returns its removal; `null` returns `undefined` (so it is a valid React 19 ref callback: `ref={registerScrollContainer}`). Registering an element already registered keeps its place and returns a removal (removal of an element is idempotent: the second call does nothing). Stable identity.

**browser, `useAnnotationKeyboardControls`:** option `scrollContainerRef` replaced by `getScrollContainers?: () => readonly HTMLElement[]`. A navigation key (and the returned `select…` / `scrollToAnnotation`) scrolls the annotation into view in each returned element, judged per element (each centres it in its own width when it is not fully in view there). `<KeyboardShortcuts>` passes the provider's `getScrollContainers`.

**ui-components, `WaveformFrame`:** `scrollContainerRef?: (el: HTMLDivElement | null) => void | (() => void)`. The frame's own ref callback returns what the prop returned, so a cleanup reaches React.

**core:**

- `SpectrogramCanvasRegistration` gains `viewId?: string` and `getScrollContainer?: () => HTMLElement | null` (a getter, called by the provider at each pass: on mount a canvas registers before its view's element attaches, so an element in the registration would be `null` there; maintainer, 2026-12-05).
- `SpectrogramCanvasIdParts` gains `viewId?: string`. `buildSpectrogramCanvasId` appends `@${viewId}` when given; throws `TypeError` for an empty `viewId` or one containing `-` or `@`. `parseSpectrogramCanvasId` reads `^(.+)-ch(\d+)-chunk(\d+)(?:@([^@-]+))?$` and returns `viewId` only when present.

**ui-components, `SpectrogramChannel`:** new optional props `viewId?: string` and `getScrollContainer?: () => HTMLElement | null`; both go into the id / the registration. `SmartChannel` passes them through (`spectrogramViewId`, `spectrogramGetScrollContainer`).

## Inside the providers

- `useScrollFollow` keeps the ordered set; `getScrollContainers` and `registerScrollContainer` are stable callbacks. The set of documents is state (`containerDocuments: readonly Document[]`, the page's own document when no view is registered), recomputed on add/remove and set only when it changes (no render for a second view in the same document). The microtask in today's `setScrollContainer` goes: a ref callback that returns a cleanup is called once on attach and the cleanup once on detach, not null-then-element on each render.
- The animation loop's follow: `for (const el of getScrollContainers()) centrePlayhead(el, …)`.
- `useZoomAnchor`: the hover listeners are attached in each document of `containerDocuments`; the scroll recorder keeps a `WeakMap<HTMLElement, number>`; the layout effect anchors each registered element (hover counts only for the element under the pointer, as `zoomAnchorX` already hit-tests). The committed-zoom ref it returns is unchanged.
- browser's `useWaveformFrame` registers through `registerScrollContainer` (and still hands the element to the root's `onScrollContainer`), with the cleanup passed through `WaveformFrame`.

## Spectrogram

- The view id: `useWaveformFrame` makes one with `useId()` and publishes it in a small context (`WaveformViewIdentityContext`: `{ viewId, getScrollContainer }`, the getter reading a ref the frame's ref callback writes), read by `TrackRows`, which passes both to `SmartChannel`. The value is the same for the view's whole life: no render.
- `SpectrogramProvider` registry: `clipId → viewKey → channel → entry`, `viewKey` = `viewId ?? ''`; the view's `getScrollContainer` is kept per view key (the latest registration's). The render pass makes one item per (clip, view) with that view's registered range and heights; `getVisibleChunkRange` calls that view's getter, and uses `getScrollContainers()[0]` when there is none or it returns `null`.
- `unregisterSpectrogramCanvas(canvasId)` finds the view key from the parsed id.

## Behaviour table (trees)

| Tree | Before | After | Upgrade guide |
| --- | --- | --- | --- |
| One view | follows, anchors | same; `getScrollContainers()[0]` | yes |
| Two views | only the last mounted follows; spectrogram in one | each follows in its own width; zoom anchors each; spectrogram in both | — |
| One of two removed | nothing follows | the other follows | — |
| Hand-built view from ui-components' `WaveformFrame` | registered with `setScrollContainer` | `scrollContainerRef={registerScrollContainer}` | yes |
| Leftover `scrollContainerRef.current` / `setScrollContainer(el)` | — | `TypeError` in app code (TS catches it) | yes |
| `<Activity>` hide/show of a view | — | goes last in the order | yes, one line |
| `useAnnotationKeyboardControls({ scrollContainerRef })` leftover | scrolled | option ignored, nothing scrolls | yes |
| Custom `SpectrogramIntegration` receiving registrations | — | may see `viewId` / `getScrollContainer`, ids with `@…` | changeset text |

## Example page

`/examples/multiple-views`: spectrogram tracks under one `WebAudioProvider`; view 1 composed from browser's parts under `WaveformRoot`; view 2 hand-built from ui-components' `WaveformFrame` (timescale, playhead, click to seek, `SpectrogramChannel` rows, `registerScrollContainer`, its own `useId()`), at another row height; a button that removes and restores view 1. Seven places (root `CLAUDE.md`). e2e: follow in both, removal, spectrogram pixels in both, zoom anchor in both.

## Doc surface

`upgrading.md` (one entry for the scroll value, one for the annotation option; the old tables at the provider-split entries name the two removed fields), `llm-reference.md`, `hooks.md`, `web-audio-provider.md`, `media-element-provider.md`, `media-element-playout.md`, the annotations guide, `llms.txt`, browser `notes/contexts.md` and `notes/provider-internals.md`, spectrogram `CLAUDE.md`, `PROJECT_STRUCTURE.md`, root README demo table. Changesets: browser, core, ui-components, spectrogram.
