# dawcore-spectrogram (`@dawcore/spectrogram`)

**Purpose:** Framework-agnostic spectrogram computation, Web Worker, and viewport-aware rendering orchestrator. Used by the dawcore Lit element layer via `<daw-spectrogram>` + `SpectrogramController`. The React Provider in `@dawcore/react/spectrogram` consumes the worker + computation primitives only and keeps its own per-track tier pipeline; it does not use the orchestrator.

**Build:** tsup, three entry blocks — main (CJS + ESM + DTS), `worker/spectrogram.worker` (ESM-only, no DTS), `orchestrator/index` (ESM + DTS) under `./orchestrator` subpath. `clean: true` only on the first block.

**Testing:** vitest with happy-dom. Tests live at `packages/dawcore-spectrogram/__tests__/` (sibling of `src/`, NOT inside it — `rootDir` is intentionally omitted from `tsconfig.json` so the sibling `__tests__/` and `src/` directories are both picked up via `include`).

**The worker module is directly testable end-to-end** — stub `self.postMessage` (capture array) BEFORE `await import('../src/worker/spectrogram.worker')`, then drive `self.onmessage({ data })` manually; mock OffscreenCanvas with a `getContext` whose `createImageData`/`putImageData` capture pixels. This exercises the real FFT → cache → render pipeline, so pixel assertions catch coordinate bugs. `worker-render-mapping.test.ts` is the reference. Vitest per-file isolation keeps the un-restored `self` stubs from leaking across files.

**To catch the worker mid-computation:** give `compute-fft` more than 2000 frames (`FRAMES_PER_YIELD`; e.g. 200 000 samples at fft 256 / hop 64). It runs synchronously up to its first yield, so messages sent right after `handler(compute)` returns arrive while it is suspended; assert it has not answered yet (`worker-audio-reregister.test.ts`).

**Shared test mocks live in `__tests__/helpers/`** (`orchestratorTestUtils.ts`: makeMockWorker/makeMockPool/makeOrchestratorWithMockPool; `poolTestUtils.ts`: trackingWorkerFactory/postedMessages/ackComputeFFTs) — extend these instead of copy-pasting mock preambles into new test files.

**The real pool can drive the real worker module:** in the pool's mock-worker factory, point one worker's `postMessage` at `self.onmessage` and relay `self.postMessage` replies to that worker's `onmessage` (`pool-worker-channel-pixels.test.ts`). Render with the cache key from the module's own reply; the other workers get a hand-written reply (`ackComputeFFTs`).

**The real orchestrator can too:** the same wiring inside `SpectrogramOrchestrator`'s `workerFactory` exercises render passes, `viewport-ready` and aborts against real FFTs (`orchestrator-audio-changed-mid-render.test.ts`, with mono clips so worker 0 does all the work).

**To see which channels a worker got,** fill channel k with the value k + 1 and read `arr[0] - 1` from the posted message (the client sends copies, so identity checks fail; `pool-channel-audio.test.ts`).

## Subpath Exports

- `@dawcore/spectrogram` — re-exports computation + worker + orchestrator class
- `@dawcore/spectrogram/worker/spectrogram.worker` — Worker URL target; use as `new URL('@dawcore/spectrogram/worker/spectrogram.worker', import.meta.url)`
- `@dawcore/spectrogram/orchestrator` — orchestrator + helpers via a focused ESM-only subpath. The root entry re-exports the same surface, but importing through `/orchestrator` ships only the orchestrator graph (no computation/worker code at the import-time level, useful for consumers that handle their own FFT pipeline).

## SpectrogramOrchestrator

Class that owns the worker pool, clip+canvas registries, viewport state, and render dispatch. Extends `EventTarget`: dispatches `viewport-ready` (CustomEvent) once per track when what is on screen of it is drawn.

**`viewport-ready` semantics:** fires **once per track for each look and view** (`readyDispatched`). `setConfig`, `setColorMap`, `setTrackSettings` and `setDevicePixelRatio` with a real change, and `setViewport` with another range, zoom or rate, clear that set, so the event comes again; a move of a clip does not, nor does a late `registerCanvas`. A track is ready when all its canvases on screen are in `done`; with none on screen, when those of its buffer are; with none there either, as soon as the pass begins. A canvas whose draw failed is not in `done`, so its track is not ready in that pass (it gets `viewport-error`). The same holds for a canvas whose computation was dropped because the clip's audio was replaced meanwhile: the pass that draws the new audio fires the event. Canvases of a clip that was unregistered count as done: there is nothing to draw. Without the "once" the count of events grows quadratically while a page loads.

**Constructor:** `new SpectrogramOrchestrator({ workerFactory, workerPoolSize?, config, colorMap?, devicePixelRatio? })`. The consumer owns worker URL resolution — pass a factory rather than baking URLs into the orchestrator.

**Settings per track:** `setTrackSettings(trackId, { config?, colorMap? } | null)` holds a track's own; `renderGroupOnce` puts them over the shared ones (core's `trackSpectrogramConfig`) at each draw, so a `setConfig` reaches the fields a track leaves out. Settings with the same two objects, and those of a track with no canvas, start no new generation: a page that loads track by track would otherwise abort the FFTs of the tracks before. Tests: `orchestrator-track-settings.test.ts`.

**A part per canvas:** `setClipPart(clipId, part)` changes what canvases registered from now on are drawn from; a canvas keeps the part its clip had when it registered, so the channels of a trimmed clip can change one after the other (the layout check is per channel for the same reason), and chunks made for different parts are drawn as separate groups (`renderGroups`). `registerClip` clears that: every canvas is of the new registration. `onDrawn` is called once per registration, after the first draw, and not for a canvas replaced while its FFT ran; `viewport-ready` waits for the pass that draws the new one. It comes after two animation frames of the worker (`afterHandover`, the internal `shown` message after `done`), because the worker hands a canvas to the browser at the end of its own frame, which waits while another FFT runs; the next draw does not wait for it. The orchestrator gets it from `createReportingWorkerPool`; the exported `createSpectrogramWorkerPool` is the same pool without that argument in its type, so the React provider reports at `done`. A view that removes something at the report also waits two frames of the page (core's `SpectrogramLayers.onScreen`), or a blank frame can show. **A released canvas is held by the worker for a while** (`releaseCanvas`): the page still shows it under the new one, and in Firefox it goes blank when its `OffscreenCanvas` is collected. Tests: `orchestrator-clip-part.test.ts`, `orchestrator-on-drawn.test.ts`.

**Lifecycle:** `registerClip` (audio data), `registerCanvas` (OffscreenCanvas + metadata), `setViewport`, `setConfig`, `setColorMap`, `setTrackSettings`. Each setter that affects render output bumps a generation counter and calls `pool.abortGeneration(newGeneration)` so stale FFT work drops cleanly — the worker treats work as stale iff `generation < latestGeneration`, so the abort must carry the NEW generation, never the previous one. `dispose()` is idempotent.

**Protected fields:** `pool`, `config`, `colorMap`, `trackSettings`, `devicePixelRatio`, `clips`, `canvases`, `viewport`, `generation`, `colorLUT`, `disposed`, `readyDispatched`, `channelCanvases`, `waiting`, `drawing`, `done`. Protected (not private) so `noUnusedLocals` doesn't flag dormant fields.

## Three-Tier Render

`scheduleRender()` coalesces for the WHOLE async render: `renderInFlight` is held until `runRender` settles, and requests arriving mid-render queue exactly one follow-up run (`renderQueued` loop in `runRenderLoop`), never a concurrent `runRender` for the same generation.

**The order is over all the clips of all tracks, and it is looked up before each draw** (`nextGroup`), not worked out once: a clip can move while the pass runs. `runRender` puts every canvas not in `done` into `waiting`, then draws one contiguous group after another until none waits, so nothing can be left out. The next group is the first one, in the order the canvases registered, of the first of these tiers (`classifyViewport()`) that has a waiting canvas:

1. **viewport tier** (`visibleStartPx` to `visibleEndPx`): what is on screen, of every track
2. **buffer tier** (`bufferStartPx` to `bufferEndPx`). How wide is the caller's choice: `<daw-editor>` gives what is on screen and core's `VIEWPORT_OVERSCAN` around it, the tiers of the React provider
3. **remaining tier**: yields via `requestIdleCallback` (setTimeout fallback) before each group, then looks again what is next

A canvas registered during the pass joins `waiting`. The React provider's pass picks with the same `classifyViewport()`. **A clip that fails loses only the rest of its own canvases in this pass** (`clipErrorAction`); the other clips and tracks are drawn. Tests: `orchestrator-draw-order.test.ts`.

Groups come from `groupRenderableChunks()` — canvases are partitioned by `(clipId, channelIndex)` FIRST (a track's canvases span channels and clips whose chunk indices interleave), then split into contiguous chunk-index runs so non-contiguous indices (e.g. `[10, 14, 15, 11]`) don't trigger one huge FFT — they're FFT'd as two groups (`10-11`, `14-15`) bounded by `fftSize` padding on each side. `groupContiguousChunks()` remains the inner contiguity primitive.

Generation is checked after every `await` — a pass that is not current any more ends there.

## Color LUT Cache

`ColorLUTCache.get(colorMapName)` returns a 256×RGB `Uint8Array` (768 bytes per entry). Copies the underlying `getColorMap` result so `clear()` yields a fresh reference even for named maps backed by module-level LUT constants. Real benefit: memoizes interpolated `ColorMapEntry[]` custom maps that `getColorMap` rebuilds on every call.

## Worker Pool Architecture

`createSpectrogramWorkerPool(workerFactory, poolSize = 2)` — `poolSize` is only the number of pre-spawned workers (clamped to the channel cap, 32). The **one-channel-per-worker invariant is load-bearing**: the worker FFT cache key is channel-agnostic (each worker stores its channel at index 0 under the same key string), so routing two channels to one worker would silently render the wrong channel's data. When audio has more channels than workers, the pool **grows lazily** to one worker per channel. **Each worker is given only the audio it is asked to compute:** worker 0 every channel of a clip, when it is registered (it also computes the mono mix), worker k ≥ 1 channel k alone, at index 0, with the clip's first request that is not mono. **That channel is a copy from worker 0 (`read-channel`, the pool's `giveChannel`), never from the arrays that were registered:** in Firefox an `AudioBuffer` given to a source node empties the arrays `getChannelData()` returned earlier, so an array kept past the registration cannot be read once the clip has played. The pool keeps only the channel count. The channels are asked for before worker 0 starts its own computation; audio replaced or removed in between ends the request with `SpectrogramAbortError`; a read that fails rejects the request once the other channels have ended, and the next request asks again; audio sent with a multi-channel `compute-fft` is cut to the one channel each worker computes, worker 0 included (`payloadForChannel`). So every worker is asked for `channelFilter: 0`, as `renderChunks` is remapped to `channelIndex: 0`. The worker module needs no channel logic for this: a worker with one array computes that array whatever `channelFilter` says, and worker 0, holding a registered clip's every channel, picks index 0. Registering an id sends `unregister-audio-data` to every worker k ≥ 1: what they hold or have computed under the id is from other audio, and they are given the new channel with the next request. The pool does not know the view mode; a clip only ever asked for as the mono mix (the React provider with `mono` on) stays on worker 0 alone. **New audio under an id that has audio replaces it:** `register-audio-data` evicts the id's FFT cache entries, as `unregister-audio-data` does (the cache key names the request, not the audio), and both mark the id's running `compute-fft` computations superseded: one whose audio was replaced or removed stops at its next yield, answers `aborted` (`SpectrogramAbortError`) and caches nothing; the caller asks again for the new audio. The orchestrator's `renderGroup` skips the group of an abort at an unchanged generation and the rest of the pass draws (`clipErrorAction` in `orchestrator/render-rules.ts`, the rule the React provider calls too, with `clipAudioChanges`, which clips have new audio: `<daw-editor>` registers its `added` and `replaced` and releases its `dropped` and `removed`, the React provider redraws its `replaced`) (`unregisterClip` schedules no render, so a pass that stopped there would leave the other clips and tracks black; `orchestrator-audio-changed-mid-render.test.ts`); `registerClip` schedules a render when the clip has canvases. `worker-audio-reregister.test.ts` covers both. Canvases are routed by channel parsed from the canvas ID (`clipId-ch{N}-chunk{M}`, anchored regex). Channel-index policy is single-sourced in `assertValidChannelIndex` (integer, 0..cap-1, thrown); `registerCanvas` validates BEFORE the OffscreenCanvas transfer. `terminate()` sets a pool-level flag — post-terminate calls reject or no-op instead of resurrecting workers via growth.

## One Context per Canvas

The worker asks a canvas for its 2d context once, at the first draw, and keeps it in the canvas's registry entry (`contextOf` in the worker). Do not call `getContext` at every draw: Firefox 159 (Playwright's build; the release 160.0.1 does not) throws on the second call for a canvas transferred to a worker, after the resize has cleared it, and the error ends the render request. A resize resets the context's state, so every draw sets the transform and smoothing again. Releasing a canvas or registering its id again drops the old context with the registry entry. The worker still holds the last ten released canvases of an id that were drawn, for 3 seconds after the last release (`RELEASED_KEPT`): the page can show them under the next picture, and Firefox blanks a canvas on the page when its `OffscreenCanvas` is collected. Ten is a measured margin, not a bound: an old chunk stays until its place is covered, however many are released meanwhile. The first draw of an id at another zoom or height lets go of those held for it (`drawAt`): the page took them away at once, and held through quick zooms they cost over a gigabyte. A draw at another pixel ratio does not: the React view keeps its old picture then. Another config, colour map or new audio draws on the same canvases and releases none. `worker-canvas-context.test.ts` has a canvas that throws on the second call.

## Generation-Based Abort

Stale FFT requests are cancelled via `abortGeneration(generation)` to the pool. After every yield a worker checks whether the computation's generation is stale (`latestGeneration`) or its audio was superseded, and returns `null` when either holds. A computation whose clip's audio was registered again or unregistered while it ran is aborted too, at an unchanged generation ("Worker Pool Architecture"). `SpectrogramAbortError` is thrown via `instanceof`; consumers catch silently.

## Lazy Per-Batch FFT

Per-render-group sample range only, padded by `fftSize` on both sides. Avoids OOM on long clips — never computes a full-clip FFT.

The padded range math is single-sourced in `computePaddedFftRange` (`computation/fftSampleRange.ts`), shared with the React `computeChunkSampleRange` so the two pipelines can't drift. Canvas-ID parsing (`parseChannelFromCanvasId`) delegates to `parseSpectrogramCanvasId` in `@waveform-playlist/core`.

## Segments: a Clip Whose Pixels Are of Different Lengths

`CanvasRegistration.segments` (core's `ClipSegment`, in seconds from the clip's start) is read at registration, as `mono` is: other segments need new registrations. `computePaddedFftRange` takes them too, with the rate of the audio; without a rate it throws. The worker cannot import core at run time (no bundler resolves it there), so the orchestrator computes the file sample of each pixel column (`computation/segmentSamples.ts`) and sends them as `columnSamples`; the worker then reads neither `samplesPerPixel` nor `globalPixelOffsets` to place a column. The React provider computes them itself, for a clip that registered with `segments`.

## Pixel Coordinate Conventions

Two pixel spaces coexist — mixing them shifts the displayed audio by the clip's timeline position:

- **Timeline-absolute** (`CanvasRegistration.globalPixelOffset`, viewport bounds): used ONLY for viewport classification, and to check the layout contract. **It is read at each classification, never copied:** a clip that moves keeps its canvases, so `<daw-spectrogram>` registers a getter that gives where the canvas is now (`originX` and the canvas's own `left`). The registration object itself is kept, so each canvas needs one of its own. While a clip is held to be moved, its canvases keep the place it has in the tracks; the drop gives them the new one. **A move draws nothing again:** what is drawn stays in `done`. `setViewport` with an unchanged state stops the FFT under way only when it was begun off screen, a waiting canvas is on screen by now, and the group being drawn is not itself wholly on screen (`isScreenHeldUp`): `<daw-editor>` calls it on every update, and an on-screen FFT stopped at each of them would never end. **The bounds are read again too**, so `ViewportState` can have getters: the editor's `visibleStartPx` and `visibleEndPx` give the scroll position as it is, while its buffer moves in steps of 100 px and is what starts a new pass. Tests: `orchestrator-moved-clip.test.ts`, dawcore's `daw-editor-spectrogram-chunk-order.test.ts`.
- **Clip-relative** (`chunkIndex * MAX_CANVAS_WIDTH`): used for ALL file-space sample math — the FFT `sampleRange` and the `globalPixelOffsets` sent to `renderChunks`.

The worker maps pixel → audio as `fileSample = clipOffsetSamples + pixel * samplesPerPixel` (`pixelColumnToFrame` in `computation/renderGeometry.ts`); `clipOffsetSamples` is captured on the FFT cache entry (and in the cache key) from the `compute-fft` message, so trimmed clips (`offsetSamples > 0`) display the right region. The React `SpectrogramProvider` passes clip-relative offsets + `offsetSamples`, so it shares this contract.

**`samplesPerPixel` counts samples at the CONTEXT's rate, a buffer can be at another** (an `AudioBuffer` the app decoded elsewhere; decoded files are at the context's). Every conversion from pixels to a clip's samples goes through `bufferSamplesPerPixel` (`computation/bufferSamplesPerPixel.ts`): the FFT range and the worker's mapping. A mapping fixed in one place alone draws the right frames from the wrong range. `ViewportState.sampleRate` is the context's rate; a change of it alone redraws. The helper imports nothing, so the worker file gains no runtime import of core.

## tsup ESM-Only Entries Emit `.d.mts`, Not `.d.ts`

The third tsup block (orchestrator subpath) is `format: ['esm']`. tsup emits `dist/orchestrator/index.d.mts` for the types, NOT `.d.ts`. The `package.json` `exports./orchestrator.types` field must match that exact path. Easy to ship wrong — `.d.ts` looks more idiomatic but resolves to nothing for ESM-only entries, breaking TypeScript subpath imports.

## Tests

Pure helper tests (chunk-grouping, color-lut-cache, viewport-classify, colorMaps, fft, frequencyScales, windowFunctions) + worker pool tests + orchestrator tests. Run with `cd packages/dawcore-spectrogram && npx vitest run` — vitest reports the current count.
