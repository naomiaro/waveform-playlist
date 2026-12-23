---
'@waveform-playlist/core': major
'@waveform-playlist/browser': major
'@waveform-playlist/recording': major
'@waveform-playlist/engine': minor
'@waveform-playlist/playout': minor
'@dawcore/transport': patch
'@dawcore/components': patch
---

An app can give the latency it measured, to either adapter, in seconds: `outputLatency` (the output alone: the playhead and everything that follows what is heard wait for it, and takes skip it) and `roundTripLatency` (output and input: takes and their preview skip it in the place of the output latency). They are options and settable properties of `NativePlayoutAdapter` and of `createToneAdapter()`, and options of `useToneAdapter()`, whose change reaches the running adapter with no new engine. `undefined` is not given: the browser's figure counts. A value that is not a finite number of 0 or more is refused with one warning, and the engine reads one on any other adapter as not given. A take keeps the values the adapter had when its playback began. The adapter's look-ahead is always added.

Tone.js adapter: the playhead and takes allow for the output latency the browser reports. Tone's default context does not pass it on, so the playhead ran ahead of the sound and a take recorded with playback landed late by it.

**Breaking (`latencyOffset` removed):** `useIntegratedRecording()`, the preview's `recordingState` and `<daw-editor>`'s `startRecording()` no longer take it: set the adapter's `roundTripLatency`. It replaced the look-ahead too, so on Tone.js subtract 0.1 from a value that had it counted in.

**Breaking (core):** `resolveRecordingOffsetSamples()` and `audibleLatencySamples()` are removed: engine's `takeLatency()` gives the seconds, core's `latencySamples()` the samples. `LatencyOptions`, `GivenLatencies` and `isLatency()` are new. The peer ranges on core start at 15.0.0-next.24 (engine, dawcore), dawcore's on engine at 16.0.0-next.7 and on `@dawcore/transport` at 0.0.18-next.27.

Engine: `EditorEngine.outputLatency` is the output latency in use; `takeLatency()` returns seconds, the look-ahead included. `useEngineRefs().getOutputLatency()` returns the engine's value. An arrangement and an engine of two installed copies, one from before this and one from after, refuse each other (the attach keys are at `/v8`).
