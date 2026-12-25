# Peaks and sample rate

Notes of Browser Package (`@waveform-playlist/browser`). Read before touching peak generation, the peak worker, `waveformDataLoader.ts`, pre-computed peaks or anything that reads the sample rate.

## Web Worker Peak Generation

**Decision:** Generate `WaveformData` in a web worker at load time, then use `resample()` for near-instant zoom changes.

**Key files:**

- `src/workers/peaksWorker.ts` — Reads the result of `createWaveformDataWorker()` (`@waveform-playlist/worklets`, `src/peaks/`) into a `WaveformData`; the `blob:` URL's lifetime is core's `startSourceWorker`
- `src/hooks/useWaveformDataCache.ts` — Cache hook, watches tracks for clips with an `audioBuffer` whose generated peaks are wanted (`wantsGeneratedPeaks` at the zoom shown now), and holds them in core's `GeneratedPeaks`
- `src/waveformDataLoader.ts` — `extractPeaksFromWaveformDataFull()` for resample + channel extraction

**Peak resolution order (`src/utils/derivePeaks.ts`)** is core's `peaksToDraw(given, generated, view)`, which `<daw-editor>` calls too: (1) `clip.waveformData` where it reaches the zoom, unless the generated peaks are wanted (`wantsGeneratedPeaks`: there are no given ones, or `regeneratePeaks` is on and they are at another rate or too coarse for the zoom) and there, (2) the worker's result for `clip.audioBuffer`, (3) empty peaks, with the lanes of the clip. Off, a clip with `waveformData` starts no job and is blank at a zoom finer than it reaches (`warnCoarsePeaks` in `utils/givenPeaks.ts` says so once per data object, and not while the sample rate is an assumed one). `useWaveformDataCache` asks by `wantsGeneratedPeaks` at the zoom shown now. Nothing about given peaks limits the zoom (maintainer, 2026-12-24, #1262).

**Peaks and duration are derived during render, never set by an effect.** This is in `providerInternals/useArrangementView.ts`, over the arrangement's tracks: `tracks` is the arrangement's tracks without their loading clips (`loadedTracks`), `duration = useMemo(timelineDuration(tracks))` (loaded audio only), and the loaded clips' records are `useMemo(derivePeaks(...))` over `tracks`, `samplesPerPixel`, `mono` and the worker hook's `version`. `peaksDataArray` is one row per track built from those records plus a placeholder record for each clip still loading (`deriveRows`, `utils/placeholderPeaks.ts`: from the loading clip's own `waveformData`, else an empty box as long as its `duration`, else no record), in the arrangement's clip order. A row can therefore hold more records than `tracks[i].clips` has clips: find a record by `clipId`, never by position. No placeholder record is built until the provider knows its real sample rate (`placeholderSampleRate: isSampleRateKnown ? sampleRate : null`). `WaveformRoot` widens the view for a placeholder that ends after the loaded audio (`placeholdersEnd(peaksDataArray)`); `duration` does not count it. `derivePeaks` is a pure function that takes the previous pass (`PeaksCache`, held in `peaksCacheRef`) and reuses three identities, each of which something downstream is keyed on: a clip's typed arrays (`Channel` redraws when they change), its `ClipPeaks` object, and its track's array. Entries are found by clip id. A new id always recomputes. For the same id, `sameInputs` checks the waveform data used, the source slice, the timeline duration in samples, both rates, zoom, channel layout, MIDI flag and fitted width. A trim gives the trimmed clip new arrays. A move gives it a new `ClipPeaks` and reuses the arrays only if those inputs stay the same. Moving a mixed-rate clip can change its fitted width by one pixel and require new arrays. `isPlaceholder` is in `sameClipPeaks` (a placeholder record is never reused as a loaded clip's). Do not add a field to `ClipPeaks` without adding it to `sameClipPeaks`, or a change to it will not reach the screen.

**The closest zooms are a line through the samples.** `extractClipPeaks` asks core's `sampleLineZoom` first: at 2 samples per pixel or closer, with peaks of one sample each, the cut keeps every sample (no `fitPeaksToWidth`) and the source's next one, which the line of a split's left half ends on, and carries `lineSamplesPerPixel`, which `ChannelWithProgress` hands on to `Channel`. `length` is still the width in pixels.

**The scale the worker makes peaks at** is the finest zoom level's (`generatedPeaksScale`, in the buffer's own samples), but not below core's base scale of 128 while that is fine enough for the zoom shown (`GeneratedPeaks.scaleFor`). All close levels are cut from the finest one's peaks: a bin that is no whole number of peaks takes in samples beside it (`resample`), so the halved scales of `<daw-editor>`, which knows no levels, would draw a level of 5 or 37 with taller bars. Peaks below 128 are freed 2 s after the last change of the zoom, the clips or the peaks when no loaded clip needs them (`releaseFineAtRest`; an unmount frees them at once), and made again on a zoom in: the clip is blank until then. Each provider has its own store, so two views of one arrangement keep what their own zoom needs. After the store has freed them, React still holds the last close cut (the previous props of the clip's fibers) until the clip renders again. Made at the zoom level itself, a 44.1 kHz buffer in a 48 kHz view has none fine enough at that zoom, `resample()` throws and nothing is drawn. A buffer whose peaks are coarser than needed (other zoom levels, another rate) is generated again.

**`useWaveformDataCache` has one piece of state, `version`.** Results live in the `GeneratedPeaks` store, read during render through `getWaveformData(buffer)`, whose identity changes with the zoom, the finest level and the rate; `version` is bumped when a job finishes and is the dependency that makes the peaks memo look again. A `tracks` change over already-generated buffers sets no state (results kept in state keyed by clip id would be rebuilt on every `tracks` change, one extra render per trim move). A job keeps running across `tracks` changes; only unmount forgets in-flight jobs, because terminating the worker rejects them (a StrictMode remount then starts them again).

**Automatic:** Any clip with `audioBuffer` (loaded or recorded) and no `waveformData` gets worker treatment — no opt-in needed. One with `waveformData` gets it with `regeneratePeaks` on, when it needs it.

**A failed job is retried on the next `tracks` change or when another buffer's job finishes, three attempts per buffer (worklets' `MAX_PEAK_GENERATION_ATTEMPTS`, which dawcore applies too; the warning is worklets' `peakGenerationFailureText`).** A crashed worker is replaced, so a retry can succeed; the limit is for a buffer that can never succeed (a CSP that blocks blob workers), which would otherwise be copied and sent again on every `tracks` change, i.e. every pointer move of a trim. Rejections caused by the unmount's `terminate()` are not counted.

## Given Peaks, Generated Peaks and `regeneratePeaks`

A clip holds seconds and no rate. `derivePeaks` turns them into samples at two rates: the view's (`DerivePeaksOptions.sampleRate`, the provider's) for the record's `startSample` / `durationSamples`, and the source's (the buffer's, else the clip's own peaks', else the view's) for `offsetSamples` / `sourceSamples` / `sampleRate`. The slice of peak data is cut at the DATA's rate (`extractClipPeaks`: `clipSourceSamples(clip, waveformData.sample_rate)`), and when that differs from the view's rate both editors cut at the nearest finer whole scale (core's `peaksScaleAtZoom`) and fit the result to the clip's box (`fitPeaksToWidth`, #1279). A move can change `clipPixelWidth` by one pixel, so the mixed-rate cache key includes that width. A cut without a box includes its last partial pixel. The same rule serves the clip's own peaks (Path A) and the worker's (Path B). Path A wins at every zoom its peaks reach, unless `regeneratePeaks` is on, the rates differ and the generated peaks are there. `fitPeaksToWidth`'s third argument is the clip's exact length in bins: the cut is rounded up to whole bins, and mapping those onto the box drew every sound early (mean -0.7 to -1.2 px, now -0.6 to +0.25, in throwaway runs over 44.1 and 96 kHz files). Peaks shorter than the clip fill only their part of the box. Generated peaks are drawn with the channels of core's `drawnChannelCount` (mono when the file is), as a placeholder and the spectrogram are, so the row keeps its height. `createClipFromSeconds` logs a per-clip warning with the clip name when the peaks' rate is not the buffer's.

## AudioContext Is the Single Source of Truth for Sample Rate

**Rule:** Never derive `sampleRate` from clips or AudioBuffers — use the AudioContext hardware rate. All decoded audio and recordings run at this rate.

- `WebAudioProvider`: `useEngineLifetime` (`useKnownSampleRate`) holds the rate as state, `sampleRate` prop ?? `48000` (provisional, no playout call) until the first adapter exists, then `adapter.audioContext.sampleRate` (the real hardware rate), set in `buildEngine`. `isSampleRateKnown` is true from mount with the prop, else from the first adapter on, and stays true after a failed build. A Tone consumer that passes no `sampleRate` prop sees 48000 until the first adapter. The provider's `sampleRateRef` is the same value for the animation loop and the zoom scroll math.
- Decoding: the arrangement decodes its sources with the context the provider attaches, the current adapter's `audioContext` (`useDecodeContext` in `useEngineLifetime.ts`), so decoded audio is at that rate.
- `useExportWav`: calls `getGlobalAudioContext().sampleRate` directly.
- **Never** fall back to 44100 or derive from `tracks[0].clips[0]?.sampleRate` — that fails in recording-only workflows.

## sampleRate From Context (Not Props)

Internal hooks (`useClipDragHandlers`, `useClipSplitting`) read `sampleRate` from `useAudioSettings()` — do NOT add it as a parameter. `useAnnotationKeyboardControls` takes it as an option and otherwise reads `useAudioSettingsOptional()`, which returns the value under either provider and `null` outside one. `useAnnotationDragHandlers` accepts optional `sampleRate` (defaults to `48000` — tone-free engine default; providers pass the real rate from context) because it's used in both WaveformPlaylist and MediaElement contexts. `SnapToGridModifier` and `calculateBoundaryTrim` are not hooks — they still receive `sampleRate` as a parameter from callers that have context access.

## Aligned Peak Resampling (waveformDataLoader.ts)

**Decision:** When slicing WaveformData before resampling to a different scale, source slice indices must align to the resampling ratio.

**Why:** WaveformData.resample() groups N consecutive source bins per output bin (N = targetScale/sourceScale). If the slice starts at a non-aligned index, output bins cover different source samples than a full-file resample would, causing zoom-dependent peak amplitude.

**Pattern (in both `extractPeaksFromWaveformData` and `extractPeaksFromWaveformDataFull`):**

```typescript
const ratio = samplesPerPixel / sourceScale;
const targetStart = Math.floor(offsetSamples / samplesPerPixel);
const targetEnd = Math.ceil((offsetSamples + durationSamples) / samplesPerPixel);
const sourceStart = Math.floor(targetStart * ratio);
const sourceEnd = Math.min(waveformData.length, Math.ceil(targetEnd * ratio));
// slice(sourceStart, sourceEnd) → resample(targetScale)
// (WaveformData.slice endIndex is exclusive, like Array.slice)
```

**Key invariant:** Floor/ceil slicing ensures all source bins contributing to target bins are included. For integer ratios (power-of-two scales like 256→1024), this gives exact bin-boundary alignment. For non-integer ratios (e.g., 256→1000), first/last bins may be slightly more inclusive than a full-file resample, but never underrepresent peaks.

**Why floor/ceil, not round:** `Math.round` can exclude a partial source bin at either boundary, underrepresenting peaks. `Math.floor` (start) and `Math.ceil` (end) are consistently inclusive — they may include one extra source bin, but the resampler's min/max aggregation makes this the safe direction for waveform visualization. The ratio is not a whole number whenever `samplesPerPixel` is not a multiple of the `.dat` scale (`samplesPerPixel` 1000 over a scale of 256 gives 3.90625); the default `samplesPerPixel` (1024) and the default zoom levels are multiples of 256.

**Mono merge:** core's `mixPeaksToMono` (weighted averaging), the one mix that `waveformDataLoader`, the recording preview (`TrackRows`), dawcore's `extractPeaks` and recording preview (`_renderRecordingPreview`) and webaudio-peaks' `makeMono` call. Change it there, not in a copy.

## AudioBuffer Deduplication in Peak Generation

**Decision:** `useWaveformDataCache` deduplicates worker jobs by `AudioBuffer` identity, not clip ID.

**Why:** When a recording is split into many clips sharing the same `AudioBuffer`, per-clip generation causes duplicate `Float32Array.slice()` allocations and OOM on large timelines.

**Implementation:** Two `WeakMap<AudioBuffer, ...>` refs:

- `generatedByBufferRef` — results (`WaveformData`), read during render via `getWaveformData(buffer)`
- `inflightByBufferRef` — in-flight worker promises

**Pattern:** Generate once per buffer; every clip sharing it finds the result by buffer when `version` bumps. `WeakMap` allows GC when `AudioBuffer` is released.

## Shared Clip Pixel Width

Use `clipPixelWidth()` from `@waveform-playlist/core` for any pixel width derived from `startSample`/`durationSamples`/`samplesPerPixel`. Both `Clip.tsx` (container) and `ChannelWithProgress.tsx` (progress overlay) must use this shared function — never `peaksData.length`, which may be shorter than the clip when audio is shorter than configured duration.
