---
'@waveform-playlist/engine': patch
'@waveform-playlist/browser': patch
---

The arrangement and the engine refuse numbers that cannot be played (#985). Until now they were stored as given, each in an undo step: `setTrackVolume('A', NaN)` put `NaN` into the mix, and `updateTrack` accepted a clip with a `NaN` start or a negative length.

- `setTrackVolume` and `engine.setMasterVolume` take a finite number of 0 or more (above 1 boosts), and `setTrackPan` a finite number from -1 to 1. Any other value throws before anything changes (no undo step, no adapter call, no `statechange`): a `TypeError` for a non-number or a non-finite value, a `RangeError` for a number out of range. The same holds for the React provider's `setTrackVolume`, `setTrackPan` and `setMasterVolume` (`useMixer()`, and `setVolume` / `setPan` of `useTrack()`).
- `setTracks`, `addTrack`, `addClip` and `updateTrack` check the `volume` and `pan` a track enters with and the numbers of each loaded clip: `startSample`, `offsetSamples`, `sourceDurationSamples`, `gain` and a `startTick` finite and 0 or more, `durationSamples` 1 or more, `sampleRate` above 0, and a `fadeIn` or `fadeOut` an object with a finite `duration` of 0 or more. `moveClip`, `trimClip` and `splitClip` throw for a value that is not a finite number (`splitClip` warned and did nothing).
- A loaded clip without `gain` or `sourceDurationSamples` (both required by `AudioClip`; a clip built without `createClip()` can lack them) gets what `createClip()` gives: a gain of 1, and the buffer's length, else the waveform data's duration, else `offsetSamples + durationSamples`. A right trim of such a clip stored a `NaN` length.
- A loading clip whose `gain`, `fadeIn` or `fadeOut` cannot be used is reported as a failure of its source when the audio arrives, as a bad `start`, `offset` or `duration` already was.
- `new EditorEngine()` throws for a `sampleRate` or `bpm` that is not a positive finite number, and ignores an `adapter.ppqn` or a `ppqn` option that is not a whole number of 1 or more, with a console warning: it takes the next valid one, else 960. Under `<daw-editor>` the editor and its engine now use the same `ppqn` when the adapter's is invalid (the engine used the adapter's 0 or 480.5).
