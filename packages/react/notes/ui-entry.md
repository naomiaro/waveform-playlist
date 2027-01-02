# The `ui` Entry (`@dawcore/react/ui`)

Folder: `packages/react/src/ui`. A path below that starts with `src/` is from `packages/react`. "The view" is the providers' view parts in `src/components`.

## Theming System

**When to add to `theme` object:**

- Visual/styling properties (colors, backgrounds, borders)
- Properties users want to customize for aesthetic consistency

**When to use separate props:**

- Functional/behavioral properties (callbacks, data, configuration)
- Properties that control what is rendered or how it behaves

**Example:** All clip header colors in `theme`, but `Clip`'s `showHeader` as a boolean prop (the view sets it when it has a `<WaveformClipHeaders />` part).

**Implementation Pattern:**

1. Define theme interface in `src/ui/wfpl-theme.ts`
2. Export `WaveformTheme` interface and `defaultTheme`
3. Extend styled-components DefaultTheme via `src/ui/styled.d.ts`
4. Components access theme via `props.theme.propertyName` in styled components
5. Colours come from the theme. The low-level parts that draw one thing take their colour as a prop (`Playhead`'s and `Selection`'s `color`, `Channel`'s `waveOutlineColor` / `waveFillColor`, `LoopRegionMarkers`' `markerColor` / `regionColor`, `PianoRollChannel`'s note colours); the component that renders them reads the theme and passes the value in (`SmartChannel` for the channels, the view for the selection and loop region; the view draws its own playhead, `AnimatedPlayhead`, in `theme.playheadColor`, and renders no `Playhead` of this entry). `SegmentedVUMeter`'s labels take `labelColor` when the app passes it, else the theme's `textColorMuted` ("SegmentedVUMeter Theming" below)

**Type Safety:** Use `Partial<WaveformTheme>` for theme props. Single source of truth in `wfpl-theme.ts`.

**Location:** `src/ui/wfpl-theme.ts`, `src/ui/styled.d.ts`

## Theme Provider Pattern

The theme stays on the providers: it is not an option of one view, the controls outside a view read it. The view's sizes and bar style are the view's `<WaveformViewOptions>`, published to the primitives through `WaveformViewInfoContext` (`{ axis, waveHeight, timeScaleHeight, barWidth, barGap, roundedBars, progressBarWidth }`). Core's `barStep()` (`peakBars.ts`) gives `Channel`'s bar loop its step: `barWidth + barGap` rounded up, at least one pixel. `SpectrogramChannel` keys its canvases on `waveHeight` so a new height registers new canvases.

**Decision:** Use styled-components `ThemeProvider` at the provider level (`WebAudioProvider` and `MediaElementProvider`).

**Implementation:**

1. Each provider accepts `theme?: Partial<WaveformTheme>`
2. Provider merges user theme with `defaultTheme` (`useMergedTheme` in `src/providerInternals`): `{ ...defaultTheme, ...userTheme }`, where a key given as `undefined` or `null` keeps the default (it is dropped before the merge)
3. Provider wraps children with styled-components `<ThemeProvider theme={mergedTheme}>`
4. All child components access theme via `useTheme()` hook from `@dawcore/react/ui`
5. `Waveform` component does NOT accept its own theme prop - gets from context

**Usage Pattern:**

```typescript
// Application level
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter} theme={darkTheme}>
  <Waveform />  {/* Gets theme from context */}
</WebAudioProvider>
```

**Why NOT pass theme to Waveform:**

- Single source of truth - theme set once at provider level
- Automatic propagation to all styled components
- Prevents theme conflicts from multiple ThemeProviders
- Follows React context pattern

**Docusaurus Integration:**

- Use MutationObserver to detect `data-theme` attribute changes
- Switch between `defaultTheme` and `darkTheme` based on Docusaurus mode
- Example: `website/src/hooks/useDocusaurusTheme.ts` detects and responds to theme toggle

## Track Selection Styling

**Theme Properties:** `selectedTrackIndicatorColor` (the mark), `selectedClipIndicatorColor` (the selected clip's line; optional, the track's mark without it), `selectedWaveOutlineColor`, `selectedTrackBackground`, `selectedTrackControlsBackground`, `selectedClipHeaderBackgroundColor`, `pianoRollSelectedBackgroundColor`

**Pattern:** `isSelected` prop flows: Waveform → Track → Clip → ClipHeader and SmartChannel. These parts show the selection by their background colours, which are under 3:1 against the unselected ones; what makes it visible is the mark the view draws over the track (`SelectedTrackMark`, from core's `selectedTrackLook.ts`), so a background is never the only sign of a state. `Track`'s optional `selectedBackgroundColor` replaces `theme.selectedTrackBackground` for a selected row (the view passes `gridSelectedTrackBackground` while the grid is drawn, and without the grid `pianoRollSelectedBackgroundColor` for a MIDI row); `Clip`'s optional `backgroundColor` fills the whole clip box (the view sets it while the grid is drawn, so clips stay solid over the lines).

## SpectrogramChannel Hook Stability

**Implementation:** `src/ui/components/SpectrogramChannel.tsx`

- `SpectrogramChannel` does not draw: it transfers its canvases to the spectrogram provider, which draws them in a worker. It takes no colour map or frequency scale.
- **A trim keeps the old picture** (core's `SpectrogramLayers`, kept in state): the canvases are those of its `shown` layers, and only the top layer's are registered. One picture is drawn at a time; the next takes the latest part. Each chunk of the old one goes when that place is covered, not with the first report. The report `onDrawn` counts two frames later (`SpectrogramLayers.onScreen`): it says that the worker has drawn, which can reach the page before the browser shows the picture, and an old picture let go at once leaves a blank frame. `<daw-spectrogram>` does the same with the same class. Tests: `SpectrogramChannelKeepsPicture.test.tsx`.
- `onCanvasRegister` / `onCanvasUnregister` are read through refs, each kept current by its own effect, so a new callback identity does not re-run the registration effect. That effect's dependencies are the top layer (its id and part), `clipId`, `channelIndex`, `waveHeight` and `visibleChunkIndices` (and the ref `canvasMapRef`).
- No `react-hooks/exhaustive-deps` suppression in the file.

## Canvas Drawing Timing (All Channel Components)

**Decision:** `useLayoutEffect` for canvas drawing (not `useEffect`) in Channel, PianoRollChannel and TimeScale. `SpectrogramChannel` does not draw: its registration effect is a `useEffect` that hands the canvases to the spectrogram provider.

**Why:** `useEffect` runs after browser paint. Since canvas drawing calls `clearRect` first, users see one frame of blank canvas before the redraw. This causes visible flicker on initial load, zoom changes, and during recording (~60fps peak updates). Layout thrashing is not a concern because ClipContainer and channel Wrapper both set explicit `width`/`height` via `.attrs()` — the browser knows container dimensions before canvases mount.

## Device Pixel Ratio and Canvas Sizes

- `useDevicePixelRatio()` is `window.devicePixelRatio` as it is, fractions included, under `DevicePixelRatioProvider` and without one. Do not round it up: in a throwaway probe on `/examples/stem-tracks` (headless Chromium `deviceScaleFactor`) a ratio rounded up to 2 used 28.6 MB of canvas backing store against 11.2 MB (1.25) and 16.1 MB (1.5) for the exact one, with no visible difference in sharpness (the canvases do not start on whole device pixels either way).
- One provider per app: `WebAudioProvider` and `MediaElementProvider` each mount it, so the view and `SpectrogramProvider`, which sits above the view, read one value and follow its changes together.
- Each canvas is sized with `canvasPixels(cssSize, ratio)` (`src/ui/utils/canvasPixels.ts`, `Math.round`, not exported): a fractional `width` attribute is truncated by the browser.
- A drawing takes its CSS width from the layout (`Math.min(length - chunkLeft, MAX_CANVAS_WIDTH)`), never `canvas.width / ratio`, and is scaled with `scaleToCanvas(ctx, canvas, cssWidth, cssHeight)` (the bitmap over the CSS size, per axis), never `ctx.scale(ratio)`: after rounding the bitmap is not `css × ratio`, and scaling by the ratio leaves the last column or row of a rounded-up canvas half drawn.
- dawcore's elements and the spectrogram worker follow the same rule. `canvasPixelSize.test.tsx`.
- A canvas is one chunk of at most `MAX_CANVAS_WIDTH` (1000) px, so a size worked out for a doc or a test is a chunk's: a 1001 px canvas never exists (the fractional sizes are a clip's last chunk and the heights).

## Canvas Draw Version Stamping

`Channel.tsx` stamps each canvas with `canvas.dataset.drawVersion` after drawing. The `useLayoutEffect` skips canvases whose stamp matches the current `drawVersion` fingerprint (derived from data, bits, colors, dimensions, drawMode). Only newly mounted canvases (no stamp) or canvases after a parameter change (stamp mismatch) get redrawn. Without this, changing `visibleChunkIndices` redraws ALL mounted chunks — causing 23ms+ spikes with multiple tracks at fine zoom.

**Also applied in `PianoRollChannel` and `TimeScale`.** All three build the stamp the same way: primitives that affect the drawing, plus `useIdentityVersion(value)` (`src/ui/hooks/useIdentityVersion.ts`) for the array or map being drawn, so a replacement with equal contents still redraws. The data must be replaced, never mutated in place: a mutated array or map keeps its identity, so chunks already on screen would not pick the change up. Anything that changes a canvas's `width`/`height` attribute must be in the stamp, because resizing a canvas clears it (`TimeScale` includes `widthX` for that reason). Two inputs are kept stable so the stamp does not change needlessly: the note array a consumer passes to `SmartChannel` must keep its identity while the notes are unchanged (the view passes the clip's own array), and `SmartScale` builds its `chunkTicks` function in a memo that does not depend on `renderTick` (`renderChunkLabels` is a second memo), so an inline `renderTick` re-renders labels without redrawing tick canvases. `TimeScale` stamps with `useIdentityVersion(chunkTicks)` and calls `chunkTicks(i)` only for the chunks it draws, so the ticks of chunks off screen are never computed. `canvasDrawVersionStamping.test.tsx` mocks `useVisibleChunkIndices` to simulate scrolling and counts `clearRect` per chunk.

## Forced Colours

The browser forces the colours of elements in forced colours, never what a canvas draws, and it forces a `background-color` to the page colour (keeping the author's alpha). So two rules: a canvas (`Channel`, `PianoRollChannel`, `TimeScale`) draws in core's `FORCED_SYSTEM_COLORS` while `useForcedColors()` says so, with the flag in its draw stamp (a toggle redraws every chunk); the spectrogram's canvases and `SpectrogramLabels` are left as they are (their colours are the data); an element whose background IS the mark (`Playhead`, `Selection`, `LoopRegion`) opts out in an `@media ${FORCED_COLORS_QUERY}` rule (core's query, never the literal) with `forced-color-adjust: none` and a system colour from the same object. Chromium does not force an SVG `fill`, and a stylesheet rule wins over the `fill` attribute: `FadeOverlay`'s area and curve paths are styled paths with their own forced rule (`fill-opacity` for the see-through fill, `vector-effect: non-scaling-stroke` for the 1 px line in the stretched viewBox). A colour that must be replaced in that rule cannot be in `.attrs()`' inline `style` (an inline style wins over the media rule): the view's `AnimatedPlayhead` keeps its theme colour in the template for that reason. Tests read the rule from the injected style text (`src/ui/__tests__/helpers/forcedColorsRules.ts`; jsdom evaluates no media query) and switch `matchMedia` with `src/ui/__tests__/helpers/forcedColors.ts`.

## Horizontal Virtual Scrolling

**Decision:** Viewport-aware canvas rendering — only mount canvas chunks visible in the scroll container + buffer.

**Implementation:**

- `ViewportStore` (an external store, read with `useSyncExternalStore`) and its `ViewportStoreContext` in `src/ui/contexts/ScrollViewport.tsx`
- `ScrollViewportProvider` wraps the `ScrollFrame` (the `ScrollArea` and, over it, its `FocusRing`) in `WaveformFrame.tsx` and observes it. It is the scroll area's parent, never its child: it measures the element in a layout effect on mount, and React attaches a ref after the layout effects of the element's children (from inside, the first measurement waited for the `ResizeObserver`'s frame). Consumers mounted in that commit take the measured width in `useSyncExternalStore`'s check after mount, a passive effect (they subscribe there too: nothing is listening yet when the layout effect runs, and `update()`'s frame notification comes after the check, or before anyone has subscribed, and changes nothing). A paint before the check draws the seeded range, the first 2.5 window widths, so a scroll area wider than that (a scaled or zoomed-out ancestor, a fixed width past the window) has no chunk drawn past those 2.5 widths until the check: on screen under a scaled or zoomed-out ancestor, and with a wide page only when it is already scrolled that far. `waveformFrameFirstMeasure.test.tsx`. A test that mounts the frame under jsdom gets a measured width of 0 (no layout): `src/__tests__/helpers/scrollAreaWidth.ts` gives the scroll area the seed width, so the measurement changes nothing
- `useScrollViewport()` returns `{ scrollLeft, containerWidth, visibleStart, visibleEnd }` or `null`
- Buffer: 1.5x viewport width on each side (core's `VIEWPORT_OVERSCAN`); scroll threshold 100 px (`VIEWPORT_SCROLL_THRESHOLD`)
- RAF-throttled scroll listener + ResizeObserver

**Components affected:**

- `TimeScale` — chunked into 1000px canvases (a single canvas crashes with long files); ticks are computed per visible chunk, never for the whole timeline
- `Channel` — absolute positioning, only renders visible chunks
- `SpectrogramChannel` — only mounts visible chunks (biggest memory win)
- `PianoRollChannel` — only mounts visible chunks
- All use absolute positioning (`left: chunkIndex * 1000px`) instead of `float: left`

**Shared hooks:**

- `useVisibleChunkIndices(totalWidth, chunkWidth, originX?)` — returns memoized array of visible chunk indices, from core's `getVisibleChunkIndices` (floor and ceil over the range, no loop over the width). `originX` converts local chunk coords to global viewport space (required for clips not at position 0). Uses string-key comparison internally for re-render gating. Exported from `@dawcore/react/ui`.
- `useChunkedCanvasRefs()` — callback ref + Map storage + stale cleanup for chunked canvases. Internal only (not exported from the entry). Uses `Map<number, HTMLCanvasElement>` instead of sparse arrays.

**Clip coordinate space:** `ClipViewportOriginProvider` in `src/ui/contexts/ClipViewportOrigin.tsx` supplies the clip's pixel `left` offset, or while dnd-kit drags it the place it is drawn at (`useDrawnLeft`: after a long scroll none of its canvases would be in view at the old one), to descendant `Channel`/`SpectrogramChannel` components. Wrapped around `ChannelsWrapper` in `Clip.tsx`. Defaults to `0` for non-clip consumers (e.g., `TimeScale`).

**Without a provider:** `useScrollViewport()` returns `null`, and `useVisibleChunkIndices` uses core's `initialVisibleRange()`, the first 2.5 window widths from pixel 0: a view drawn without a `ScrollViewportProvider` draws that much and no more. A server render (and the hydrating render) uses the first 2.5 × core's `SERVER_WINDOW_WIDTH` (1024) px, with or without a provider, so the two agree. No component draws every chunk.

**Overscan buffer contract:** The 1.5× container-width buffer in `ViewportStore` (`ScrollViewport.tsx`, read through `ScrollViewportProvider`) is core's `VIEWPORT_OVERSCAN`, which `classifyChunkTiers()` in the `spectrogram` entry (`src/spectrogram/spectrogram-helpers.ts`, called by `SpectrogramProvider`) reads too, so the two cannot drift.

**dnd-kit:** how the Feedback plugin is configured per draggable (`Clip.tsx`, and the `annotations` entry's `AnnotationBox.tsx`) is in the project skill `dnd-kit`, "Feedback is configured per entity". A `Clip` with `drawsOwnMove` has no Feedback: whoever renders it draws the move by its `startSample` and `durationSamples`, which a clip needs whose width changes on the way (a MIDI clip under a changing tempo).

## Bar Width Peak Aggregation (Channel.tsx)

**Invariant:** When `barWidth + barGap > 1` (step > 1), each bar must aggregate ALL peaks in its range using min-of-mins / max-of-maxes. Never sample a single peak per bar — skipping intermediate peaks loses amplitude data, causing zoom-dependent visual inconsistency.

**Performance:** When `step === 1` (the common case), the aggregation loop body never executes — zero overhead.

**Implementation:** The bar math is core's `peakBars.ts` (`barStep`, `aggregatePeaks`, `calculateBarRects`, `calculateFirstBarPosition`, `scalePeakByGain`, `addBarToPath`), shared with dawcore's `<daw-waveform>` and tested in core. Channel.tsx calls these helpers in its `useLayoutEffect`; `ChannelBarStep.test.tsx` and `ChannelRoundedBars.test.tsx` test them through `Channel`. The step from bar to bar is `barStep(barWidth, barGap)`: whole peaks, rounded up, at least 1, so a fractional `barWidth` never reads a bar's peaks from the middle of a min/max pair, and with a gap of 0 or more bars never overlap (an overlap would paint slivers under the inverted modes' masks and even-odd fill).

## Line Through the Samples (Channel.tsx)

With `lineSamplesPerPixel` (`PeakData`'s field) `Channel` draws core's `addSampleLineToPath` in place of bars, and the bar options do nothing: `strokeSampleLine` strokes it in the `normal` mode, and in the `inverted` one fills the canvas and cuts the line out (`destination-out`), so the wave's colour and the progress behind show through as they do in a bar. `length` stays the width in pixels, so chunks, overlays and the clip's box are the same in both. `ChannelSampleLine.test.tsx`.

## Rounded Bars (Channel.tsx)

`roundedBars` batches ALL bars of a chunk into ONE path with a single fill — never per-bar `beginPath`/`fill` (perf at barWidth 1 × 1000px chunks) and never `destination-out` punching (leaves `a·(1−a)` residue with semi-transparent outline colors). Inverted+rounded paints the complement via full-chunk `rect()` + bar subpaths + `fill('evenodd')`; gap and no-peak columns become covered by the complement (square inverted leaves them transparent — documented on the prop). `addBarToPath` (core) owns the square-corner fallback for browsers without `ctx.roundRect` (Safari <16, Firefox <112); the caller passes the pill radius (`barWidth / 2`). `PianoRollChannel` draws its notes through it too: never call `ctx.roundRect` directly.

## PianoRollChannel (MIDI Visualization)

**Decision:** Canvas-based MIDI note rendering as a third rendering mode alongside waveform and spectrogram.

**Pattern:** Follows `Channel.tsx` exactly — chunked canvases via `useVisibleChunkIndices` + `useChunkedCanvasRefs` + `useClipViewportOrigin`. Same styled-components `.attrs()` pattern for frequently changing props.

**Props:** `midiNotes` and `pixelAtBeat` (core's `PixelAtBeat`: the pixel of the clip for a beat of its notes) flow through `SmartChannel`, which draws a piano roll when `midiNotes` is not null (an empty array included: that is a MIDI clip without notes yet). That branch comes FIRST in `SmartChannel`, ahead of the spectrogram branches, so `renderMode` and the spectrogram props are ignored for such a clip; keep it first. `'piano-roll'` is not a `RenderMode`; the clip's notes are the discriminator, the same rule as core's `clipKind`. A consumer must pass the same array while the notes are unchanged: `SmartChannel` substitutes no shared empty array, because a missing `midiNotes` means an audio clip. Without `pixelAtBeat` the roll is drawn empty, with a warning in development. The wrapper carries `data-piano-roll`.

**Note rendering:** Velocity maps to opacity (0.3–1.0), pitch range auto-fits to actual data (not full 0-127), minimum 2px note width/height.

**Theme colors:** `pianoRollNoteColor`, `pianoRollBackgroundColor`, `pianoRollSelectedBackgroundColor` in `WaveformTheme`. The notes keep one colour; a selected clip changes its background, so a selection redraws no canvas.

**The trim handle's line limits these colours.** `clipBoundaryColor` is 3:1 against both backgrounds and the notes (`themeContrast.test.tsx`), so a dark theme's selected background can only be a little lighter than the unselected one (dark `#2b1a08`), and the light theme's notes cannot go much darker than `#276565` (3.1:1 against the black line; `#1f5858` is 2.6:1). To set selected and unselected further apart, change the line's colour first.

**Location:** `src/ui/components/PianoRollChannel.tsx`

## Controls Outside Scroll Container

**Decision:** Track controls render in a fixed-width `ControlsColumn` outside the scroll area, not inside it.

**Layout:** `Wrapper (display: flex)` → `ControlsColumn (flex-shrink: 0)` + `ScrollFrame (flex: 1)`, which holds `ScrollArea (overflow-x: auto, flex: 1)` and its `FocusRing`. Only the waveform/timescale area scrolls.

**Why:** Sticky-positioned controls inside `overflow-x: auto` cause browsers to set non-zero `scrollLeft` during layout recalculation when React renders wide content.

**Scroll anchoring fix:** `ScrollArea` uses `overflow-anchor: none` to prevent browsers from adjusting scroll position when content size changes (e.g., 13 MIDI tracks rendering ~12,000px of wide content). Pure CSS, no JS event listeners.

**Props:** `WaveformFrame` accepts `trackControlsSlots?: React.ReactNode[]` and `timescaleGapHeight?: number`. Track is channels-only (no controls rendering).

**`scrollContainerRef` may return a cleanup.** `WaveformFrame` calls it with the `ScrollArea` element and passes a returned function through to React as its ref cleanup, so React calls the cleanup on detach instead of calling the callback with `null` (a callback that returns nothing gets `null`, as a plain ref callback does). The providers' `usePlaybackControls().registerScrollContainer` is such a callback; a view built on the frame registers with the provider through it. A new function each render detaches and attaches the element again. `waveformFrameScrollRef.test.tsx`.

**Implications:** No `controlsOffset` or `controlWidth` in click handlers, playhead positioning, selection, auto-scroll, or zoom calculations.

## Deferred Viewport Store Notifications (React 19 Compatibility)

**Problem:** `ViewportStore` uses `useSyncExternalStore`. During playback with auto-scroll and many tracks, React 19's concurrent rendering time-slices across frames. If the store notifies listeners while React's previous render is still yielded (`workInProgressRoot` is set), React throws "Should not already be working" in dev mode.

**Fix:** `ViewportStore.update()` defers listener notification by one frame via `requestAnimationFrame`. `cancelPendingNotification()` called in provider cleanup. Located in `src/ui/contexts/ScrollViewport.tsx`.

## will-change CSS Budget (Firefox)

Firefox enforces a `will-change` memory budget of 3× document surface area. Only use `will-change` on elements that actively animate (playheads, progress overlays). Static elements like canvas chunks and backgrounds should NOT have `will-change` — they already get GPU compositing from `transform: translateZ(0)` without triggering the budget.

## TrackMenu Portal Positioning

**Pattern:** `position: fixed` dropdown portaled to `document.body`, repositioned on scroll.

- Opens to the **right** of the trigger button (not below) since controls column is narrow
- Falls back to left if viewport edge reached
- `window.addEventListener('scroll', handler, { capture: true, passive: true })` — capture phase catches scrolls from any ancestor, not just window
- Scroll, resize and the post-open refinement (dropdown ref is null on first render) share one `requestAnimationFrame` slot, cancelled on close: scroll and resize measure at most once per frame (the open itself measures synchronously as well)
- `top`/`left` go through `.attrs()` as inline style — never interpolate them in the template
- **Never put function-derived `items` in effect deps** — `itemsProp(close)` creates a new array each render, causing infinite `setState` → render → effect loops
- Escape key closes the menu

## FileDropZone Hidden Input Pattern

`FileDropZone` is a website component (`website/src/components/FileDropZone.tsx`), not part of this package. For programmatic `.click()` on file inputs, use `opacity: 0; width: 0; height: 0; pointer-events: none;` — NOT `clip: rect(0,0,0,0)` or `display: none`. Add `onClick={(e) => e.stopPropagation()}` on the input to prevent event bubbling back to the Zone's click handler.

## Important Patterns (UI-Specific)

- **Stable React Keys for Tracks/Clips** - Always use `track.id` / `clip.clipId` as React keys, never array indices. Index-based keys cause DOM reuse on removal, breaking `transferControlToOffscreen()` (can only be called once per canvas) and causing stale OffscreenCanvas references.
- **Per-Track Maps Must Use Track ID** - Any `Map` storing per-track overrides (render modes, configs) must be keyed by `track.id` (string), not array index. Index keys break when tracks are added/removed.
- **A spectrogram canvas registers with the geometry it is drawn for.** `SpectrogramChannel`'s optional `offsetSamples` / `durationSamples` (`SmartChannel`: `spectrogramOffsetSamples` / `spectrogramDurationSamples`) go into each registration, and the provider renders that range instead of the clip's own. They are in the canvas key and the registration effect's dependencies with `length` and `waveHeight`: a transferred canvas cannot be registered again, so a new range mounts new canvases, registered under the same ids, each after the old canvas's id is unregistered: every registration has its own removal (the register/unregister log pairs up, and a registration over a live id always means two live canvases, which `SpectrogramProvider` warns about). Omitted, a registration has neither field and the provider uses the clip's. `SpectrogramChannelRange.test.tsx`.
- **`SpectrogramChannel` releases its canvases in every cleanup, and mounts fresh ones when the effects run again.** The registered ids are a `Set` (a remount under the same id must not add a duplicate that is unregistered once per copy); the registration effect drops ids whose canvas is gone from the canvas map (which `useChunkedCanvasRefs` prunes of disconnected canvases in a passive effect declared before it) or replaced by a canvas mounted in its place and not yet transferred (`releaseUnmounted()`), before it registers the new canvases. The unmount effect's cleanup unregisters every id: React runs it for an unmount, StrictMode's simulated unmount, an `<Activity>` hide and Fast Refresh, and cannot tell them apart, and after a hide it may be the LAST cleanup (a channel deleted while its `<Activity>` is hidden runs none). When that effect's setup runs again on the same component, it raises a `generation` that is in the canvas key, so fresh canvases mount and register: a transferred canvas cannot be handed to the worker a second time. While `releasedRef` is set the registration effect does nothing: on a reveal it runs before that setup, and a canvas that mounted while hidden or in the reveal commit would otherwise be registered, replaced and registered again (one extra worker handover and one extra provider draw pass). Cost: under StrictMode (development) each mount registers, releases and registers again; an `<Activity>` reveal draws its canvases from scratch. The same choice as the provider's engine on a hide (dispose, rebuild on the reveal). `SpectrogramChannelUnregister.test.tsx`.
- **A spectrogram canvas names its view.** `SpectrogramChannel`'s optional `getViewNumber` and `getScrollContainer` (`SmartChannel`: `spectrogramGetViewNumber` / `spectrogramGetScrollContainer`) are read when a canvas registers, through refs updated in an effect that runs before the registration effect, so a new function identity registers nothing again. The view number ends the canvas id (`@N`, core's `buildSpectrogramCanvasId`) and goes into the registration with the getter, so the same clip can be drawn in several views under one provider. They are getters because a canvas registers in a passive effect of the commit that mounts the view, before a value from the view's state could arrive. Without `getViewNumber` the ids have no view part. `SpectrogramChannelView.test.tsx`.
- **Canvas Cleanup on Chunk Changes** - `useChunkedCanvasRefs` runs cleanup on every render (no dependency array) because the virtualizer can unmount canvases between any render. SpectrogramChannel's worker registration effect uses `visibleChunkIndices` as a dependency so it re-runs when chunks mount/unmount, cleaning stale registrations and transferring new canvases in a single pass.
- **Virtual Scrolling Chunk Offsets** (the `spectrogram` entry, `SpectrogramProvider`) - Its canvas registry may contain non-consecutive chunks (e.g., chunks 50-55). Use `extractChunkNumber(canvasId)` (`spectrogram-helpers.ts`) to get the real chunk index — never compute offsets by summing widths from array index 0.
- **Multi-Channel Rendering Fairness** (the `spectrogram` entry, `SpectrogramProvider`) - Render visible chunks for ALL channels before background batches. Sequential per-channel rendering causes channel starvation when generation aborts interrupt background work.

## Timescale and Grid (Time and Beats Rulers)

**Architecture:** `TimeScale` is a tick renderer per chunk: `widthX`, `chunkTicks(chunkIndex)` (the `RulerTick`s, `{ pixel, type }`, of one 1000 px chunk) and `renderChunkLabels(chunkIndex)`. It draws each tick from the bottom at the height of its tier (core's `rulerTickHeight`: major full, minor half, minorMinor a quarter): major ticks in `timeColor`, the others in `timeMinorTickColor`, else `timeColor` at 60 % opacity; in forced colours (`useForcedColors`, followed while it changes) every tier in `CanvasText`, solid, since the browser forces the colours of elements but not what a canvas draws. The canvases are anchored to the bottom of a border-box container whose 1 px bottom border is the line under the ruler, so they start 1 px above it: the container is `overflow-y: clip` with `overflow-x` visible, so that row is cut wherever the timescale is placed: in a view without `WaveformFrame` too (inside one, `TimescaleWrapper`'s `overflow: hidden` clips it as well, and can cut a label past `widthX`); the timescale's own container cuts nothing at its sides. dawcore's `<daw-ruler>` has the same geometry and the same clip. The whole timescale, labels included, is `aria-hidden`. `SmartScale` is the presentation layer: it builds `chunkTicks` from core's rulers and the labels (`RulerLabel`, or the app's `renderTick`).

**Two modes in SmartScale, both from core:**

- **Temporal:** `computeTimeTicks` (steps from `timeRulerSteps(sampleRate / samplesPerPixel, sampleRate)`, labels from `formatRulerTime`).
- **Beats & bars:** `computeMusicalTicks` with core's `songGrid(musicalTime, axis)`, in units of the beat grid; its `pixelOf` puts a tick at the pixel a clip starting at it is drawn at.

**Label spacing:** core thins the labels by their width, a character width times the label's length; `SmartScale` passes 0.625 × the label font (0.75rem) at the root font size, followed by `useRootFontSize` (core's `observeRootFontSize` in `useSyncExternalStore`; 16 px on the server and in the hydrating render), or its `labelCharWidth` prop. Labels sit 2 px right of their tick at the top, a major label bold, minor labels in `timeMinorLabelColor`, else `timeColor` at 75 % opacity.

**The grid (`SmartGrid`):** the timeline grid the view's `<WaveformGrid />` draws under the rows. Props `durationMs` (as `SmartScale`'s, so the ticks get the ruler's width), `width` (the drawn width, never wider) and `height`. Its ticks come from the hook `SmartScale` uses, `src/ui/hooks/useRulerChunkTicks.ts` (`useRulerChunkTicks`, and `useBeatStripes` for core's `beatStripeRanges` with the same `pixelOf`): one computation, so the lines fall on the ruler's ticks; the label width only spaces labels and moves no tick, so the grid passes a constant one (`GRID_LABEL_CHAR_WIDTH`): it depends neither on `<WaveformTimescale labelCharWidth>` nor on the root font size, and a font-size change does not rebuild it. It draws with elements, no canvas (a canvas as tall as the rows holds width × height × dpr² × 4 bytes per chunk, over 100 MB at 40 tracks on a 2x screen; a decoration that is the same along its height costs nothing as elements): a line at every tick, a 0-wide element with a 1 px left border at `left: <tick pixel>px`, `top: 0; bottom: 0` (major `[data-grid-line='major']` in `gridMajorLineColor`, the others `'minor'` in `gridMinorLineColor`), and in beats mode a stripe element on every other beat where a beat is 12 px or more and under 512 px (`gridHighlightColor`), under the lines. Only the visible chunks are rendered (`useVisibleChunkIndices` over `width`), each a `GridChunk` box at its chunk's left holding its own lines at chunk-local pixels, nothing past `width`; `GridChunk` is memoised on the `chunkTicks` and `stripes` functions, whose identity changes only with their inputs, so a scroll or a re-render with the same inputs rebuilds no chunk. The colours are in the box's styled rule (descendant attribute selectors), never inline: an inline style would beat the forced-colours rule. Each key falls back to `defaultTheme`'s value when the theme lacks it (all four keys are optional in `WaveformTheme`). Forced colours: the box opts out (`forced-color-adjust: none`) and its `@media ${FORCED_COLORS_QUERY}` rule makes every line `FORCED_SYSTEM_COLORS.gridLine`, the minor ones a dashed border, and hides the stripes; no `useForcedColors()`. The box carries `data-waveform-grid`, is `aria-hidden` and `pointer-events: none`. dawcore's `<daw-grid>` draws the same way. Where it is drawn and what it does to the rows is the view's (`packages/react/notes/view-parts.md`); this entry gives `Track` `selectedBackgroundColor` and `Clip` `backgroundColor` for it.

**Why integer PPQN math:** Millisecond-based modular arithmetic (`counter % marker === 0`) breaks with non-integer beat durations (e.g., 119 BPM = 504.20ms/beat — modulo never hits 0). Integer tick space avoids this entirely.

**The song and the ruler are two contexts, read with one hook.** `MusicalTimeContext` (`src/ui/contexts/MusicalTime.tsx`) is the song's `{ tempos, meters }`, by beat: the two providers fill it (the arrangement's, or `MediaElementProvider`'s prop), a view with neither gives its own. `BeatsAndBarsProvider` has `scaleMode` alone, the ruler that is drawn: a tempo there would be a second owner of the arrangement's. `useBeatsAndBars()` gives `{ scaleMode, musicalTime }` and is always an object (maintainer, 2026-12-28), so a musical snap works without the provider, as in `<daw-editor>`. A value that core's `musicalTimeProblem` refuses is read as 120 bpm in 4/4 with one development warning, checked once per object in a `WeakMap`: every reader goes through the hook, never `use(MusicalTimeContext)`. The ticks, the stripes and the providers' snap all come from core's `songGrid` of that value and the view's axis, which is made for the same tempos. Switch modes with the prop instead of mounting and unmounting.

## Clip Draggable Data Shape

All three draggables in `Clip.tsx` include `startSample` and `durationSamples` in their `data` object (alongside `clipId`, `trackId` when the `Clip` was given one, `trackIndex`, `clipIndex`, and optional `boundary`). This allows modifiers like `SnapToGridModifier` to compute absolute timeline positions for grid snapping.

## SegmentedVUMeter Color Stops

**Above-0 dB support:** `dBRange` defaults to `[-50, 5]`. Output meters can exceed 0 dB when mixed tracks sum hot. Input meters (microphone) are clamped to 0 dB by the audio driver. Default color stops include `{ dB: 2, color: '#ff0000' }` as an "over" indicator for output signals. Red zone starts at -1 dB.

## SegmentedVUMeter Live Source

`<SegmentedVUMeter meter={source} />` takes a core `MeterSource` and draws each published value straight to the DOM in a layout-effect subscription; React does not render for a level change. The `levels` / `peakLevels` props are for a meter driven by props.

- The subscription keeps, per segment, what it last drew (lit, peak marker) and writes `backgroundColor`, `opacity`, `boxShadow` and `data-peak` only where that changed. Both paths get these values from one function, `segmentVisual()`, so a React render and a direct write can never disagree; change the look there only.
- The component still renders from `meter.getSnapshot()`, so the first paint and any later render (a prop change) show what the subscription last drew. The only state it reads from the meter is the channel count, through a `useSyncExternalStore` selector that returns a number (a microphone's count is known only after its stream is set up).
- Two guards keep the DOM and React's record of it from drifting apart (both covered in `SegmentedVUMeterSource.test.tsx`): the container is keyed on whether a `meter` is attached, so switching between `meter` and `levels` remounts the segments instead of leaving the last drawn levels behind (React would write nothing, because its previous render already matched the new props); and a dependency-less layout effect redraws the current value after every commit, because React writes only the styles that differ from its previous render and so can leave a value published between a render and its commit overwritten.
- Segment colours are memoized per threshold set (`segmentColors`); do not call `getColorForDb` per segment in the render or draw loops.
- `useThrottledValue(source, { updateRate })` (`src/ui/hooks/useThrottledValue.ts`) is the generic "source as React state, at most N times a second" hook; `useMeterLevels` is its meter-typed alias and the `recording` entry's `useRecordingProgress` wraps it too. It shows a lone change at once and always ends on the latest value; `updateRate: Infinity` passes every value through.

## SegmentedVUMeter Theming

**Decision:** Transparent background, no padding/border-radius — consumers control container styling. Scale/channel labels: the `labelColor` prop wins; without it the theme's `textColorMuted`, and `#666` with no theme (a light-page colour: no grey is 4.5:1 on both white and the dark theme's `#1e1e1e`). Inactive segments use `rgba(128, 128, 128, 0.2)` to work on any background. Use transient `$props` for color, not CSS variables.

## PlayheadProps

**No style that depends on the device pixel ratio is rendered.** A server does not know the ratio, and hydration keeps the server's style. `Playhead`, `PlayheadWithMarker` and the view's `AnimatedPlayhead` render the exact width (and position), and a layout effect writes them on whole device pixels. Tests: the hydration cases of `playheadEdge.test.tsx` and `src/__tests__/onePlayheadOneProgress.test.tsx`.

`PlayheadProps` holds what BOTH providers can give: `position`, `color`, `edgeColor`, `isPlaying`, `visualTimeRef` (required), `axis`. Do not add a prop that only one provider has: the other would have to pass a placeholder. The raw position is not a prop (no built-in playhead reads it): a consumer's playhead reads `usePlaybackRefs().currentTimeRef`, and engine values with `useEngineRefs()`. `PlayheadWithMarker` places itself from `visualTimeRef` (kept current by the provider per frame and on seek, pause, stop and the end of playback, under both providers; it has no fallback for a missing `visualTimeRef`, so hand-built props without it throw in its effect) and runs its own animation loop while playing; a new field means updating it and the upgrade guide, because custom playheads only pick it up when their authors do.

## Error Boundary

`WaveformErrorBoundary` from `@dawcore/react/ui` catches render errors. Uses plain CSS (no styled-components) so it works without `ThemeProvider`.

## Clip-Gain Waveform Scaling

`Channel`'s optional `gain` prop (default 1) scales the aggregated peak at draw time via core's `scalePeakByGain` (gain magnitude, clamped to ±1, the same object back at unity so the hot path allocates nothing). It is part of `drawVersion`, so a gain change redraws without new peak data. `SmartChannel` forwards it through `...props`; spectrogram and piano-roll ignore it. The view opts in with `<WaveformTracks gainScaled>` (off by default) and reads each clip's value from `ClipPeaks.gain`. dawcore's `<daw-waveform>` calls the same core helper.

## Small Component Rules

- **No element id is a literal.** An id written in the component is shared by every instance, so two players on a page collide and a label reaches the other one's input. Use `useId()` (alone, or as the stem of a template string: `SelectionTimeInputs`, `SpectrogramSettingsModal`). `src/__tests__/oneOwnerPerExport.test.ts` scans the package for a literal `id=` or `htmlFor=`.
- **A component reads nothing from the page.** A value another component holds arrives as a prop or through a context, never through the DOM (`document.querySelector`, another element's events): `SelectionTimeInputs` takes `format` as a prop, and the bound component of the same name passes the provider's.
- **Hover/active styling is CSS only.** Use `&:hover` / `&:active`; a hover mirrored in state costs two renders per hover and a new styled-components class each time. Keep props for states CSS cannot see (`$isDragging`).
- **`TimeInput` keeps only the in-progress edit in state** (`{ text, format, refusedAt } | null`); the displayed text is the draft's or `formatTime(value, format)`. **Enter and blur hand it over, Escape drops it, and text that is not a time stays with a message (maintainer, 2026-12-24).** Focus never leaves on Enter. The shown text is no edit, so tabbing through never rounds the value; any other text is compared with `value`, not with what is shown: over a `1` that stands for 1.4, `1.0` sets exactly 1 (maintainer, 2026-12-25). Text being typed outlasts a change of `value`; refused text does not, or the field would hide the new value. A draft that no longer applies is dropped during render, not only hidden: the old format or value can come back. The message's `role="alert"` element is drawn only while there is a message, new each time: an alert that arrives with its text is said, VoiceOver's cursor stops at an empty one, and in Chrome it does not say a text the same live region had before (heard 2026-12-25). **Its space is always reserved, as high as the text needs (maintainer, 2026-12-25):** the blur of a press shows it, and a button that moved then misses its click. The space is generated content (`data-message`), not a hidden copy, which a text search or `getByText` would find; a read-only field keeps it too, so that switching `readOnly` moves nothing. Both rulings hold for every field that refuses a typed time, in both editors.
- **`parseTime` returns `number | null`, and `formatTime` carries a rounding of the seconds.** Parsing is whole-string regexes, never `parseFloat`/`parseInt` (they stop at the first character they cannot read: `'1.5abc'` would be 1.5). The clock formats read `s`, `m:s` and `h:m:s`; the first part may be any size, later parts must be under 60. `formatTime` rounds the seconds with `(seconds % 60).toFixed(d)` and carries into the minutes when that reaches 60 (59.9996 → `00:01:00.000`; `timeFormat.test.ts`). Do not round the whole time with `toFixed` and split the string: `toFixed` writes exponent notation from 1e21. The hours print through `digits()`, and the `seconds` / `thousandths` formats through `fixed()`, for the same reason. Hours do not wrap at 24; a negative, `NaN` or infinite time prints as zero in the format. `parseTime` also refuses a number too large to be finite (the regexes pass any number of digits, and from about 1.8e308 `Number()` gives Infinity) and a non-string from plain JS. dawcore's `formatDisplayTime` truncates instead (its own choice).
- **`FadeOverlay` memoises its path on `(width, curveType, type, gain)`** and rounds coordinates to two decimals; `left` and colour change far more often than the shape. It draws core's `fadeCurvePaths` (the path data `<daw-editor fades>` draws too, from `fadeGainAt`) at the clip's `gain` (an exponential fade's shape depends on it), so `Clip` passes its `gain` down; `Clip` sizes the two overlays with core's `drawnClipFades` (the lengths the players play, in the widths `<daw-editor fades>` draws too; its `xAt` bends the curve on even bars), inside `ChannelsWrapper`, so a loading clip dims them with its body. The line along the curve is drawn outside forced colours too, in `fadeCurveColor`, else `clipBoundaryColor` (#1267).
- **`PlaybackRateSelect` is driven by props** (`value`, `onChange`, `rates`, `disabled`, `className`), like `TimeFormatSelect`; the `/media-element` entry's component of the same name reads `usePlaybackRate()` and passes them in. It is a native `<select>` (`BaseSelect`) with `aria-label="Playback speed"`. `rates` defaults to `DEFAULT_PLAYBACK_RATES` (0.5, 0.75, 1, 1.25, 1.5, 2). A `value` that is not among `rates` (a speed set from code) is added to the options, sorted, so the select never shows a speed that is not the one playing.
