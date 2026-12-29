---
'@waveform-playlist/core': major
'@waveform-playlist/ui-components': major
'@waveform-playlist/browser': major
'@waveform-playlist/engine': major
'@waveform-playlist/spectrogram': patch
'@dawcore/components': patch
---

Both editors space time evenly or bars, as the app chooses (#1234). Time is the default. For even bars: `<WebAudioProvider timelineAxis={beatsAxis}>` (and on `MediaElementProvider`), with `beatsAxis` from `@waveform-playlist/core`, or `<daw-editor timeline-axis="beats">` after `import '@dawcore/components/beats-axis'`. Clips, waveforms, notes, spectrograms, fades, the rulers, the grid, snaps, drags and annotations follow every tempo of the song there. `samplesPerPixel` is then the zoom at 120 bpm, and an audio track without a `timebase` stays on its beats when the tempo changes. An app that does not name `beatsAxis` has none of its code in the bundle.

**Breaking (`@waveform-playlist/browser`, `@waveform-playlist/ui-components`):** what places something on the timeline takes one value, `axis`, in place of `samplesPerPixel` and `sampleRate`: `SnapToGridModifier`, `ClipCollisionModifier`, `useAnnotationDragHandlers`, `useAnnotationKeyboardControls`, `Clip`, `Playhead`, `PlayheadWithMarker` and what `renderPlayhead` is given, `WaveformViewInfo` and `FrameData`. An app passes what the new hook `useTimelineAxis()` returns (`pixelAtSeconds`, `secondsAtPixel`, `pixelAtBeat`, `beatAtPixel`).

**Breaking (`@waveform-playlist/engine`):** `calculateSplitPoint` is removed. `useClipSplitting` splits at the exact time of the playhead, as `<daw-editor>` does, and no longer at the start of its pixel.

**Breaking (`@dawcore/components`):** `scale-mode="beats"` says only that the ruler and the grid show bars; for the evenly spaced bars it had, add `timeline-axis="beats"` and the import. `ticks-per-pixel` is removed: `samples-per-pixel` is the zoom of both timelines (`ticksPerPixel * sampleRate / (2 * 960)` with the native adapter). `<daw-ruler>` and `<daw-grid>` take `axis` and `musicalTime`. The beats ruler no longer keeps 32 bars at least.

New in core: `timeAxis`, `beatsAxis`, `TimelineAxis`, `TimelineAxisKind`, `TimelineAxisView`, `secondsMoved`, `firstTempoZoom`, `isSameZoom`, `isMovedOnAxis`, `timeGrid`, `TimeGrid`, `SecondsAxis`, `drawnClipFades`, `DrawnFade`, `FadedClip`, `cutSegmentPeaks`, `SegmentPeaksSource`, `takeSegments`, `RunningTake`, `segmentDrawing`, `SegmentDrawing`, `SegmentLine`, `sameSegments`, `PeakData.segments`, `SpectrogramCanvasRegistration.segments`. `songGrid` and `beatPixels` take an axis.

`@dawcore/components` needs core 15.0.0-next.56.
