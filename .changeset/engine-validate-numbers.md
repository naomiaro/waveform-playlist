---
'@waveform-playlist/engine': patch
'@waveform-playlist/browser': patch
---

Reject non-finite, negative, and out-of-range mixer, clip, edit, and constructor numbers in `@waveform-playlist/engine` (#985):

- `Arrangement.setTrackVolume` (`>= 0`, finite) and `setTrackPan` (`[-1, 1]`, finite), plus `EditorEngine.setMasterVolume` (`>= 0`, finite) and `useMasterVolume`, throw `TypeError`/`RangeError` before mutating state, undo history, subscribers, refs, or adapters, and normalize `-0` to `0`.
- `Arrangement.setTracks`, `addTrack`, `updateTrack`, `moveClip`, `trimClip`, `splitClip`, and `_replaceTrack` validate track mixer numbers, loaded-clip numbers, fade objects (`fadeIn`/`fadeOut`), and edit deltas before mutating state or pushing undo history; omitted `gain` and `sourceDurationSamples` are normalized at ingestion (`1` and buffer length / `offsetSamples + durationSamples`) so playback and right-trim never receive `undefined`.
- `resolveLoadingClip` also rejects non-finite or negative `gain`, `fadeIn`, and `fadeOut` via its `{ unusable }` return path.
- `EditorEngine` validates positive finite `sampleRate` and `bpm` in the constructor before touching adapters or arrangements, and ignores non-integer or `< 1` `adapter.ppqn` / `options.ppqn` with a warning so `<daw-editor>` and `EditorEngine` stay in agreement.
