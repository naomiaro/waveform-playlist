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

`registerSpectrogramCanvas({ canvasId, canvas, clipId, channelIndex, chunkIndex, widthPx, heightPx, offsetSamples?, durationSamples?, segments?, viewNumber?, getScrollContainer?, onDrawn? })` is invoked by `SpectrogramChannel` immediately after `transferControlToOffscreen()`: one canvas with its full metadata per call. The provider gives it to the orchestrator as `canvasOf` (`spectrogramClips.ts`) writes it, and keeps nothing: which canvases there are, and which are drawn, the orchestrator knows. `unregisterSpectrogramCanvas(canvasId)` is the counterpart on chunk unmount. Neither renders the provider.

**What a canvas registers with and what is read later.** The id, the size and the part of the audio (`offsetSamples` / `durationSamples`) are the registration's: the view draws a trim being dragged before `tracks` has it. Its track, its place on the timeline, its channels (`mono`) and the rate of `segments` are getters over `placesRef`, the clips of the latest render: a clip can move, or get its audio, after its canvases registered. A canvas cannot be registered twice, so a new range comes as new canvases (`SpectrogramChannel` keys them on it, and unregisters each old id before the new canvas registers under it). The release of a trim draws nothing: its canvases were already drawn for that range. A trim leaves the audio where it is on the timeline, so a view that draws the clip from another sample than the track has begins as much later or earlier than the track's `start` (`globalPixelOffset`). `trimChunkOrder.test.tsx` has a trim through the real view, `registeredRange.test.tsx` the ranges.

**`onDrawn` of a registration is called once,** when the browser has the picture, for all channels of the clip together; `SpectrogramChannel` then lets go of the picture it kept, chunk by chunk.

Canvas IDs follow `${clipId}-ch${channelIndex}-chunk${n}`, followed by `@${viewNumber}` for a canvas registered with a view number. An unknown id given to `unregisterSpectrogramCanvas` starts nothing. The format's build/parse is single-sourced in `@waveform-playlist/core` (`spectrogramCanvasId.ts`).

**A second live canvas under one id is warned about in development.** The provider asks `hasCanvas` before it registers one and says so once (`console.warn` behind the `NODE_ENV` guard; root `CLAUDE.md`, "Development-Only Code Tests the Condition at the Site"): two views that give a clip's canvases the same ids, one of which stays blank. `SpectrogramChannel` unregisters an id before a remounted canvas registers under it, so the library's own views never trigger it (`twoViews.test.tsx` mounts the real channel through a remount). Its text is in `src/__tests__/productionBundleDropsWarnings.test.ts`.

**Several views under one provider each draw the clip.** Each canvas has the `viewBounds` of its own view, measured on that view's element: the registration's `getScrollContainer`, read at each look-up, else the first registered view (`usePlaybackControls().getScrollContainers()[0]`). There is one function per getter (`boundsByView`), so the orchestrator measures each view once per look-up. Unregistering one view's canvases leaves the other view's. Two views that register the same clip without view numbers share ids, and the clip draws in one of them only. `twoViews.test.tsx`.

## SpectrogramChannel Index vs ChannelIndex

**`SpectrogramChannel`** has two index concerns: `index` (CSS positioning via Wrapper `top` offset) and `channelIndex` (canvas ID construction, e.g. `clipId-ch{channelIndex}-chunk0`). In "both" mode, `SmartChannel` passes `index={props.index * 2}` for layout interleaving but `channelIndex={props.index}` for correct canvas identity. When `channelIndex` is omitted it defaults to `index`. Never use the visual `index` for canvas IDs — the worker and Provider registry expect sequential audio channel indices (0, 1).

## The Orchestrator Draws, the Provider Says What There Is

**The drawing is `SpectrogramOrchestrator` of `@dawcore/spectrogram`, which `<daw-editor>` uses too:** the order (on screen, buffer, rest), what stops a computation, what is drawn again, errors, the audio the workers hold. A change to any of that is made there, for both editors (`packages/dawcore-spectrogram/CLAUDE.md`). The provider has one effect that hands over the state after each render that changed something: the shared look, each track's own (`syncTracks`), the pixel ratio, the clips (`syncClips`) and the view. All of them can be said again at no cost, so the effect compares nothing.

- **The order of these calls is part of it:** the clips come before `setViewport`, which starts the pass.
- **A scroll that mounts no canvas renders nothing,** so a `scroll` listener on the document (capture) calls `setViewport` with the same object: it asks whether the computation under way holds up the screen.
- **What a clip draws as is not asked of `isReady`** (`useTimeline().isReady`; false until an engine is attached and no source is pending, the first time): a track whose audio is decoded draws meanwhile. A clip without audio is not registered; its canvases wait, and the render that brings the audio registers it.
- **Audio is given by its `AudioBuffer`** (`audio`), so clips that share one (a split) share it in the workers, and it is released with the last clip on a track that draws `spectrogram` or `both`.

**`ensureOrchestrator()` is the only constructor:** lazy, on the first audio a spectrogram track has or the first canvas. It is disposed in an effect cleanup, which React also runs when it keeps the component and runs its effects again (a hidden `<Activity>` shown again, StrictMode): the next effect makes another and hands everything over again, so nothing about what the workers hold may be kept in a ref. `SpectrogramChannel` registers its canvases again by itself after such a cleanup. `realPoolMessages.test.tsx` checks on the real pool that no FFT request carries audio after it. **Every test of this folder that uses `installFakeWorkers()` (`__tests__/helpers/fakeWorkers.ts`) fails when a worker is left running after unmount, or is sent anything after `terminate()`.**

**A track's config counts for the fields it gives, the provider's for the rest:** core's `trackSpectrogramConfig`, called by the orchestrator and in the view's `WaveformRoot` (labels, settings dialog). An Apply stores what differs from the provider's (`ownSpectrogramConfig` in `WaveformRoot`'s `onApply`; maintainer, 2026-12-29), and makes no undo step when that is what the track has.

**A spectrogram choice is stored on the track.** The arrangement owns a track's `renderMode`, `spectrogramConfig` and `spectrogramColorMap`; the provider keeps no per-track overrides. `setTrackRenderMode` and `setTrackSpectrogramConfig` call `arrangement.updateTrack` (from `useArrangement()`), so each is an undo step. What the change does is core's `changeTrackView`, which `<daw-editor>` calls too: the same track back, so no step, when it has that already (an unset mode counts as `'waveform'`, a config is compared by its fields) and for the mode of a MIDI track. The second leaves the mode alone and keeps the track's colour map when none is given. Every reader takes the track's field, then the provider's prop. `choicesOnTheTrack.test.tsx` mounts the real providers on a real arrangement with fake workers. The faked-hook tests give `useArrangement` one object for the whole test, as the real hook does: a new object per render changes the setters and the integration value.

**`config` and `colorMap` are compared by content** (`useStableByContent`): the guide writes `config={{ … }}` inline, and the integration value follows these props.

## Overscan Buffer (1.5x Viewport)

**Critical:** the buffer the orchestrator is given (`boundsOf` in `spectrogramClips.ts`) MUST be the range `ViewportStore` in the `ui` entry's `ScrollViewport.tsx` mounts canvases for (whose `visibleStart` / `visibleEnd` `useVisibleChunkIndices` reads). Both come from core's `calculateViewportBounds` with `VIEWPORT_OVERSCAN`, and before the scroll container is known from core's `initialViewportWidth()`, so the chunks the virtualizer mounts first are the ones computed first. With a smaller buffer, canvases mounted beside the screen count as "remaining": they wait for an idle page and come into view blank.

## The Device Pixel Ratio Comes From the App Provider

`useDevicePixelRatio()` (the `ui` entry) under the `DevicePixelRatioProvider` that `WebAudioProvider` mounts: the same value the view's canvases are sized for. A new ratio draws every registered canvas again (the worker resizes the transferred bitmaps from the ratio it is sent). Never `window.devicePixelRatio` here: this provider sits above the view.

## Spectrogram Menu Items Outside the Scroll Container

**Gotcha:** a view's scroll coordinates (its scrolling element's `scrollLeft` and `clientWidth`) do NOT include `controlWidth`. Controls render in a fixed `ControlsColumn` outside the scroll area. Never add `controlWidth` to a canvas's `globalPixelOffset` or to the bounds of a view (`spectrogramClips.ts`).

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
