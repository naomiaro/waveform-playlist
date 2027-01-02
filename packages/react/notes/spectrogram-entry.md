# The `spectrogram` Entry (`@dawcore/react/spectrogram`)

Folder: `packages/react/src/spectrogram`; a file named below without a folder is there.

**Purpose:** React Provider + UI for spectrograms. Computation, worker, and the framework-agnostic orchestrator live in `@dawcore/spectrogram`. This entry supplies `SpectrogramProvider`, menu/settings components, and the `SpectrogramIntegrationContext` value the provider entries consume.

**Nothing of `@dawcore/spectrogram` is re-exported here.** Import `computeSpectrogram`, `getColorMap`, `getFrequencyScale`, `createSpectrogramWorker`, `createSpectrogramWorkerPool`, `SpectrogramAbortError`, `SpectrogramWorkerApi` and `FrequencyScaleName` from `@dawcore/spectrogram`, and build the worker URL with `new URL('@dawcore/spectrogram/worker/spectrogram.worker', import.meta.url)` (`@dawcore/react` has no worker subpath).

## Spectrogram Integration Context

**Pattern:** The provider entries define an interface + context, this entry provides implementation via a Provider component. Same pattern as `@dawcore/react/annotations`.

**Flow:** The provider entries define `SpectrogramIntegrationContext` → this entry creates `SpectrogramProvider` that supplies components/functions → the view's components (`WaveformRoot`, `TrackRows`, `TrackControlsColumn`) read `use(SpectrogramIntegrationContext)` and render without spectrograms when it is `null`.

**Throwing Context Hooks (Kent C. Dodds Pattern):**
`useSpectrogramIntegration()` throws if used without the provider. This follows the [Kent C. Dodds context pattern](https://kentcdodds.com/blog/how-to-use-react-context-effectively) — fail fast with a clear error instead of silently rendering nothing.

```typescript
// Components that need spectrograms — throws if <SpectrogramProvider> missing
const integration = useSpectrogramIntegration();

// Internal components that render with or without spectrograms
// read use(SpectrogramIntegrationContext) directly to get null when absent
const spectrogram = use(SpectrogramIntegrationContext);
```

**Location:** `packages/react/src/SpectrogramIntegrationContext.tsx`

## Single-Call Canvas Registration

`registerSpectrogramCanvas({ canvasId, canvas, clipId, channelIndex, chunkIndex, widthPx, heightPx, offsetSamples?, durationSamples?, viewNumber?, getScrollContainer? })` is invoked by `SpectrogramChannel` immediately after `transferControlToOffscreen()`: one canvas with its full metadata per call. The Provider stores the canvas in its registry (`CanvasRegistry` in `canvasRegistry.ts`, held in `spectrogramCanvasRegistryRef`: per clip, per view, per channel, in registration order; `canvasRegistry.test.ts`) and forwards the OffscreenCanvas to the worker pool. `unregisterSpectrogramCanvas(canvasId)` is the counterpart on chunk unmount.

**`onDrawn` of a registration is called once,** after every channel of the phase that drew the canvas is done, so the channels of a clip change together; `SpectrogramChannel` then lets go of the picture it kept, chunk by chunk.

**A canvas registers with the geometry it is drawn for; the provider renders that.** The height and the range of the audio (`offsetSamples` / `durationSamples`) are kept with the registration only (`CanvasRegistry`), and dropped on unregister. Each canvas is rendered for the range it registered with (`resolveClipRange` in `spectrogram-helpers.ts`), field by field falling back to the track's clip: the view draws a trim being dragged before `tracks` has it. A canvas cannot be registered twice, so a new range comes as new canvases (`SpectrogramChannel` keys them on it, and unregisters each old id before the new canvas registers under it), and the registration bumps `spectrogramCanvasVersion`, which is what re-renders. A `tracks` change alone redraws nothing (the release of a trim: its canvases were already drawn for that range), except for a clip with canvases whose audio is new: a buffer replaced under the same clip id, or audio that arrived after its canvases, is drawn again, as the orchestrator's `registerClip` does. Which clips: `@dawcore/spectrogram`'s `clipAudioChanges` (its `replaced`), over `clipAudioKeys` (`audioRegistration.ts`: every clip, `null` for one without audio, so a clip not seen before is not counted: its canvases' registration draws it, and an add or a split stays one pass). The offset also places the chunks for the viewport tiers (the picture is in clip coordinates): a trim leaves the audio where it is on the timeline, so a view that draws the clip from another sample than the track has begins as much later or earlier than the track's `start`. Counted per view, since another view may still draw the track's clip. `trimChunkOrder.test.tsx` has a trim through the real view. A caller that registers without a range gets the clip's range from the track, and so no redraw for a range change at the same pixel length. `registeredRange.test.tsx` fakes the worker pool and the four provider hooks.

Canvas IDs follow `${clipId}-ch${channelIndex}-chunk${n}`, followed by `@${viewNumber}` for a canvas registered with a view number. The registry remembers where each id was added (clip, view, channel) and `unregisterSpectrogramCanvas` removes it from there, without parsing the id; a view and a clip with no canvases left are dropped. An unknown id leaves the provider's state alone and starts no pass (the pool is still told, which is a no-op in the worker).

**A second live canvas under one id is warned about in development.** `CanvasRegistry.add` returns true when an id is registered by another canvas while the first is still registered, and the provider says so once (`console.warn` behind the `NODE_ENV` guard; root `CLAUDE.md`, "Development-Only Code Tests the Condition at the Site"): two views that give a clip's canvases the same ids, one of which stays blank. `SpectrogramChannel` unregisters an id before a remounted canvas registers under it, so the library's own views never trigger it (`twoViews.test.tsx` mounts the real channel through a remount). Its text is in `src/__tests__/productionBundleDropsWarnings.test.ts`.

**Several views under one provider each draw the clip.** The registry keeps a clip's canvases per view, under `viewKey(viewNumber)` (`spectrogram-helpers.ts`: the view's number, 0 for canvases registered without one), each view with the `getScrollContainer` of its latest registration. Each view is drawn at the height its canvases registered with and gets its own viewport tiers (on-screen chunks first), measured against its own element: the registration's getter, read when the pass runs, else the first registered view (`usePlaybackControls().getScrollContainers()[0]`). Unregistering one view's canvases leaves the other view's. Two views that register the same clip without view numbers share ids, and the clip draws in one of them only. `twoViews.test.tsx`.

The format's build/parse is single-sourced in `@waveform-playlist/core` (`spectrogramCanvasId.ts`); `extractChunkNumber`/`computeChunkSampleRange` are thin adapters over core's `parseSpectrogramCanvasId` + `@dawcore/spectrogram`'s `computePaddedFftRange` — don't reintroduce local regex/range math.

## SpectrogramChannel Index vs ChannelIndex

**`SpectrogramChannel`** has two index concerns: `index` (CSS positioning via Wrapper `top` offset) and `channelIndex` (canvas ID construction, e.g. `clipId-ch{channelIndex}-chunk0`). In "both" mode, `SmartChannel` passes `index={props.index * 2}` for layout interleaving but `channelIndex={props.index}` for correct canvas identity. When `channelIndex` is omitted it defaults to `index`. Never use the visual `index` for canvas IDs — the worker and Provider registry expect sequential audio channel indices (0, 1).

## Provider Owns the Worker Pool

The Provider creates and owns the `createSpectrogramWorkerPool` instance internally. `ensureWorkerPool()` is the only constructor: lazy, on the first audio a spectrogram track needs, the first canvas registration or the first spectrogram render (the computation effect). The `SpectrogramOrchestrator` from `@dawcore/spectrogram` exists for the dawcore Lit element path, not the React Provider — the Provider's own FFT/render pipeline handles per-track configs.

**The pool is the one owner of the audio it holds.** The provider asks it (`registeredAudioClipIds()`) on every run of the pre-registration effect and keeps no list of its own. The pool is terminated in an effect cleanup, which React also runs when it keeps the component and runs its effects again (a hidden `<Activity>` shown again, StrictMode): a list kept in a ref would outlive the pool, the next pool would never get the audio, and every FFT request would then carry a copy of the clip's whole audio (12.5 MB per request for the stereo track of `/examples/mir-spectrogram` in a throwaway run). `realPoolMessages.test.tsx` checks this on the real pool and worker client with a recording fake `Worker`: no FFT request carries audio after a hide and reveal or under StrictMode (StrictMode is covered only by this unit test: on the example page the provider mounts before the audio loads, so the simulated unmount finds nothing registered). `poolResources.test.tsx` covers StrictMode and `<Activity>` with a fake pool whose `terminate()` clears its audio, as the real one does.

**What is registered** (`audioRegistration.ts`): one entry per `AudioBuffer`, under a key from `createAudioKeyOf` (a `WeakMap`). Clips that share a buffer (a split) share it, and every FFT request names that key as the pool's `clipId`; the worker's cache key still carries each clip's range, and canvas ids stay per clip. Only the buffers of clips on tracks drawing `spectrogram` or `both` are registered. A buffer is released when no such clip uses it any more: its track goes back to `waveform` or the clip is removed, also the last track (the worker drops its FFT cache). A waveform track on a buffer that a spectrogram track also uses keeps it. The effect is not gated on `WebAudioProvider`'s `isReady` (`useTimeline().isReady`; false until an engine is attached and no source is pending, the first time): a track whose audio is decoded draws meanwhile, and its FFT requests would carry the audio.

**A track's config counts for the fields it gives, the provider's for the rest:** core's `trackSpectrogramConfig`, called here, in the view's `WaveformRoot` (labels, settings dialog) and by the orchestrator behind `<daw-editor>`. An Apply stores what differs from the provider's (`ownSpectrogramConfig` in `WaveformRoot`'s `onApply`; maintainer, 2026-12-29), and makes no undo step when that is what the track has.

**A spectrogram choice is stored on the track.** The arrangement owns a track's `renderMode`, `spectrogramConfig` and `spectrogramColorMap`; the provider keeps no per-track overrides. `setTrackRenderMode` and `setTrackSpectrogramConfig` call `arrangement.updateTrack` (from `useArrangement()`), so each is an undo step. What the change does is core's `changeTrackView`, which `<daw-editor>` calls too: the same track back, so no step, when it has that already (an unset mode counts as `'waveform'`, a config is compared by its fields) and for the mode of a MIDI track. The second leaves the mode alone and keeps the track's colour map when none is given. Every reader takes the track's field, then the provider's prop. `choicesOnTheTrack.test.tsx` mounts the real providers on a real arrangement with a fake pool. The faked-hook tests give `useArrangement` one object for the whole test, as the real hook does: a new object per render changes the setters and the integration value.

**`config` and `colorMap` are compared by content** (`useStableByContent`): the guide writes `config={{ … }}` inline, and the integration value and the render effect follow these props.

## Worker Pool Architecture (in `@dawcore/spectrogram`)

For details on `createSpectrogramWorkerPool`, generation-based abort, lazy per-batch FFT, and contiguous chunk grouping, see `packages/dawcore-spectrogram/CLAUDE.md`. The Provider consumes these primitives but does not own their implementation.

## Overscan Buffer (1.5x Viewport)

**Critical:** `classifyChunkTiers` (`spectrogram-helpers.ts`) MUST use the same 1.5× viewport-width buffer as `ViewportStore` in the `ui` entry's `ScrollViewport.tsx` (whose `visibleStart` / `visibleEnd` `useVisibleChunkIndices` reads). Both read core's `VIEWPORT_OVERSCAN`, so the number has one source. Before the scroll container is known (`viewport` null), `classifyChunkTiers` takes the viewport to be core's `initialVisibleRange()`, the range the virtualizer starts from, so the chunks it mounts first are the ones computed first. Without this, canvases mounted in the buffer zone (by the virtualizer) remain black — they're classified as "remaining" and get aborted during scrolling before background batches render them.

## Three-Tier Rendering Pipeline (React Provider)

**Decision:** Classify chunks into viewport/buffer/remaining instead of binary visible/remaining.

**Why:** The virtualizer only mounts chunks within the 1.5× buffer. A binary split with a 1.5× buffer classifies ALL mounted chunks as "visible", making phase 1 FFT cover 5-6 chunks (~4.5s) instead of 2 viewport chunks (~1.5s).

**Tiers:**

- **Viewport:** Chunks intersecting exact scroll viewport — fast first paint (~1.5s cold, ~80ms cached)
- **Buffer:** Chunks in 1.5× overscan but outside viewport — prevents black chunks on scroll
- **Remaining:** Off-screen chunks, each group after a `requestIdleCallback`

**The tiers are over all the clips of all tracks, and what is next is asked for before each draw** (`DrawOrder` in `drawOrder.ts`), from where the clips are and what the views show at that moment (`placesRef`, the scrolling element): what is on screen of the last track comes before the overscan of the first, and a clip moved onto the screen during a pass is next. Neither a move nor a scroll nor a new canvas draws anything again for this. The look-up is made again only after a change (new `placesRef`, a view that scrolled or was resized): made for every draw it grows with the square of the clips. The rule is `classifyViewport` of `@dawcore/spectrogram`, which the orchestrator of `<daw-editor>` uses too; `classifyChunkTiers` calls it. While a clip is held to be moved, it counts at the place it has in the tracks. A draw under way is stopped when it holds up the screen, by the rule `<daw-editor>` follows too (`drawHoldsUpScreen` of `@dawcore/spectrogram`): the effect asks on every run (`stopForScreen`), and so does a scroll. The drawing goes on in a new generation, with the stopped chunks waiting again. Tests: "the order over all clips" in `unfinishedPass.test.tsx`.

**The channels of a clip are matched by chunk number** (`makeJob` in `paintPlan.ts`): they register one after the other, so one can have more canvases than another, or the same in another order.

**Contiguous grouping (critical):** Buffer indices may map to non-contiguous chunk numbers (e.g., indices `[0,3,4,5]` → chunks `[10,14,15,11]`). Always use `groupContiguousIndices()` before an FFT (`DrawOrder.next()` does) — without it, min-to-max spanning computes a huge FFT range (96K frames / 4.5s instead of 16K / 700ms per group).

## What Is Drawn Stays Drawn

**One painter draws the canvases that are registered and not drawn yet** (`SpectrogramPainter` in `spectrogramPainter.ts`, made once by the provider), one FFT at a time. It holds which canvases are drawn (`done`), by registration and not by canvas id, since a new canvas registers under the id of the one it replaces. What waits is worked out from that and from `CanvasRegistry`, and stored nowhere, so a canvas that mounts or unmounts has nothing to be kept in step with: it joins or leaves, the draw under way goes on, and nothing is drawn twice. Do not raise the generation for a mount: in a fast scroll there are several a second, and each would stop work for the screen.

**The draw under way ends early for two reasons only:** what it draws is out of date (`redraw`: a clip's look, its audio, the device pixel ratio, the sample rate), or it holds up the screen (`stopForScreen`, by `drawHoldsUpScreen`). A canvas that went while its FFT ran is left out when the FFT is there. What is on screen does not wait for an idle page either (`wake`). The orchestrator of `<daw-editor>` does the same.

**The provider's effect tells the painter what changed** and returns early when nothing did (a mixer move gives new `tracks` objects). A look belongs to a clip, not to a track: a clip can move to a track with another one. `paint()` gives the painter a plan (`planPaint` in `paintPlan.ts`), and only canvases registered by then are drawn with it (`planned`): a view registers its canvases for a new zoom before the provider's effect has that zoom, and a plan of the old one would draw them wrong and count them as drawn. A job holds the canvases of one clip, one view and one part of the audio, since a channel can have its canvases for a new part before the other.

**A failed clip goes by `@dawcore/spectrogram`'s `clipErrorAction`, the orchestrator's rule:** a draw no longer current ends, with its error dropped; an abort of the current one (the worker answers `aborted` for a computation whose audio was replaced or removed while it ran) ends only that clip; any other error is warned about. The clip's rest is left, and tried again after the others when a canvas has registered or gone since. `spectrogramPainter.test.ts` has the painter alone, with a seeded test of random mounts, unmounts and scrolls (each canvas is drawn once); `unfinishedPass.test.tsx` has the provider, with one of random looks (every registered canvas ends drawn at the current ratio).

## The Device Pixel Ratio Comes From the App Provider

`useDevicePixelRatio()` (the `ui` entry) under the `DevicePixelRatioProvider` that `WebAudioProvider` mounts: the same value the view's canvases are sized for. A new ratio draws every registered canvas again (the worker resizes the transferred bitmaps from the ratio it is sent). Never `window.devicePixelRatio` here: this provider sits above the view.

## Spectrogram Menu Items Outside the Scroll Container

**Gotcha:** a view's scroll coordinates (its scrolling element's `scrollLeft` and `clientWidth`) do NOT include `controlWidth`. Controls render in a fixed `ControlsColumn` outside the scroll area. Never add `controlWidth` to chunk pixel positions in `clipLeft` (SpectrogramProvider) or in `classifyChunkTiers`.

## Settings Modal Form Is a Draft

**The draft holds only the edits.** `SettingsForm` keeps `edits` (a partial config) and `editedColorMap`; a field shows its edit, else the config's value, else the default (`SPECTROGRAM_DEFAULTS`; hop size `fftSize / 4`).

- **Apply** sends the config with the edits that are changes on top and `editedColorMap ?? colorMap`, and only when there is a change or the colour map differs from the given one. Otherwise it only closes: an unchanged Apply would be an undo step that does nothing (maintainer).
- **An edit is a change** when it differs from the config's value and from what the form showed for the field before any edit (`untouched`): the default for a field the config does not have (so a checkbox toggled away and back over a config without `labels` writes nothing); half the sample rate for Max Frequency; for the hop size, `fftSize / 4` of the config's FFT size while the FFT size is the config's, and nothing once the FFT size is edited to another (an unset hop size is drawn as a quarter of the FFT size Apply writes, so a hop picked after an FFT change is always an edit).
- **An edit that is not a change is not written,** so fields the form does not show (`alpha`, label colours), an unset `maxFrequency` and a custom colour map (an array, shown as the option "custom") go back as they came.
- **Max Frequency with no value** shows `sampleRate / 2` (the `sampleRate` prop; `WaveformRoot` passes `useAudioSettings().sampleRate`: the adapter's context rate once an engine has been built, and before that the provider's `sampleRate` prop, or core's `assumedSampleRate` of the tracks without one, in `src/providerInternals/useEngineLifetime.ts`), and is empty without that prop.
- **An emptied number field stays empty while typing and means unset,** for all four number fields (Min Frequency, Max Frequency, Gain, Range): `editNumber` stores `undefined` for empty text (what a number input gives for text that is not a number), the field shows `''`, and Apply leaves every `undefined` field out of the config it sends, so the provider's value draws, or the default without one (`SpectrogramProvider`'s `?? 0` / `?? 20` / `?? 80`).
- **A config `hopSize` that is none of the four overlap steps gets an option of its own,** labelled `<n> (custom)`, as a custom colour map gets the option "custom": the select would otherwise show its first option for a value the config does not hold.
- The Apply button reads the theme's `button*` keys (`WaveformTheme` in `src/ui/wfpl-theme.ts`, made the styled-components theme in `src/ui/styled.d.ts`).

`SpectrogramSettingsModal` is a dialog shell plus an inner `SettingsForm` that is mounted only while `open`. The form's `useState` initialisers read the props once per open; there is no props-to-state sync effect. Do not add one: the call site (the view's root, `WaveformRoot`) re-renders on playback and zoom, and an effect keyed on `config` identity would reset the open form to defaults whenever the fallback `{}` was a new object. The native `close` listener (Escape) is attached once and reads `open`/`onClose` from a ref. `settingsModalKeepsEdits.test.tsx` mounts the real `<Waveform />` call site with a fake integration (no worker pool) to cover the entry and the view together. The call site passes a module-constant empty config, so that test alone would not catch a sync effect coming back; the unit test that re-renders with a fresh `{}` does.
