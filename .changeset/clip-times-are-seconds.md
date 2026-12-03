---
'@waveform-playlist/core': major
'@waveform-playlist/engine': major
'@waveform-playlist/browser': major
'@waveform-playlist/ui-components': patch
'@waveform-playlist/playout': patch
'@waveform-playlist/recording': patch
'@waveform-playlist/spectrogram': patch
'@dawcore/components': patch
'@dawcore/transport': patch
'@dawcore/midi': patch
---

A clip's times are seconds, and a clip holds no sample rate (part 1 of #913; fixes #1059). `AudioClip` has `start`, `duration`, `offset` and `sourceDuration` in place of `startSample`, `durationSamples`, `offsetSamples`, `sourceDurationSamples` and `sampleRate`; `startTick` is unchanged. A clip means the same on a 44.1 kHz and on a 48 kHz machine, and no reader chooses a rate to divide by. The upgrade guide has the rename table ("Rename first: clip times are seconds").

- core (breaking): the clip fields above. `createClip` is removed; `createClipFromSeconds` takes `start` (was `startTime`) and no `sampleRate`; `createClipFromTicks` takes `duration`, `offset` and `sourceDuration` in seconds. `clipStartTime`, `clipEndTime`, `clipOffsetTime` and `clipDurationTime` are removed (read the fields). `carveClipRange` takes its range in seconds. The type `Timeline` and `createTimeline()` are removed: no package read them, and a timeline's length is the latest clip end (`Math.max` of `clip.start + clip.duration`). `isLoadingClip` is true for a clip that names a `src` and has neither an `audioBuffer` nor `midiNotes`, so a clip with a `src`, peaks and no audio is now loaded from its `src`.
- core (new): the clip-time grid. Clip times are compared in whole units, 282,240,000 per second, which every common sample rate divides: `CLIP_TIME_UNITS_PER_SECOND`, `MIN_CLIP_DURATION_SECONDS` (0.1), `clipTimeUnits`, `clipTimeSeconds`, `clipEndUnits`, `clipDurationUnits`. A sample count is derived at the rate of what is being indexed: `clipTimelineSamples(clip, rate)` (a view's or an engine's timeline) and `clipSourceSamples(clip, rate)` (the clip's buffer or peaks); each end is rounded from its own time, so clips that touch in seconds touch in samples.
- engine (breaking): `moveClip`, `trimClip`, `constrainTrimDelta` and `splitClip` on the arrangement and on `EditorEngine` take seconds (a delta, or the time of the split), and `moveClip` returns seconds. `getClipBounds()` returns `{ start, duration, offset, sourceDuration }`. The pure operations (`constrainClipDrag`, `constrainBoundaryTrim`, `canSplitAt`, `splitClip`) take seconds. Every edit computes on the grid and stores the result, so clips that touch stay touching at every sample rate. A loaded clip without a `start` (a clip in the old shape) is refused with a `TypeError`; its old fields are not read. A clip still loading of unknown length holds one grid unit at its start (it was one sample).
- browser (breaking): `ClipCollisionModifier.configure()` needs `sampleRate` (the provider's; a pixel is `samplesPerPixel / sampleRate` seconds). Without it the modifier leaves the drag unconstrained and warns once. `ClipPeaks.startSample` and `durationSamples` are samples of the view, at the provider's rate; `ClipPeaks.sampleRate` is the rate of the clip's source (its buffer's, else its own peaks', else the provider's), `offsetSamples` is counted at it, and the new `sourceSamples` is how much of the source the clip plays. A buffer at another rate than the provider's is drawn at its real width: its peaks, also those the worker computes, are scaled to the view. `useExportWav` schedules each clip at `clip.start`, `clip.offset` and `clip.duration`.
- recording: a take enters as a clip in seconds of its own buffer.
- spectrogram: a clip's range is counted in the samples of its buffer, and its position at the provider's rate.
- playout: the Tone adapter schedules a clip from its seconds.
- ui-components: the comments of `Clip`, `SmartChannel` and `SpectrogramChannel` say which rate each sample prop is counted in. No behaviour change.
- transport: the native player reads a clip's seconds; it no longer reads `startSample` as timeline samples at the context's rate. `ClipEvent` (what `ClipPlayer` generates and consumes) is in seconds: `start`, `offset`, `duration`, `fadeInDuration`, `fadeOutDuration` replace `startSample`, `offsetSamples`, `durationSamples`, `fadeInDurationSamples`, `fadeOutDurationSamples`.
- dawcore: `editor.exportAudio()` and the native player place a clip at the same time when its buffer's rate is not the context's (#1059; the export divided the clip's position by the clip's rate, the player read it at the context's). `daw-clip-move` and `daw-clip-trim` carry `detail.delta` in seconds (was `deltaSamples`); `daw-recording-complete` carries `start`, `duration` and `offset` in seconds (were `startSample`, `durationSamples`, `offsetSamples`); `startRecording()` takes `start` in seconds (was `startSample`). The peer floors are raised: `@waveform-playlist/core` 13.0.0-next.19, `@waveform-playlist/engine` 14.0.0-next.16, `@dawcore/transport` 0.0.16-next.19.
- `@dawcore/midi`: `loadMidiTracks` takes no `sampleRate`, and its options argument is optional. A `sampleRate` that is still passed is ignored.
