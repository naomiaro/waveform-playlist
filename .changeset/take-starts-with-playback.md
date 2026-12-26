---
'@waveform-playlist/engine': minor
'@waveform-playlist/worklets': minor
'@waveform-playlist/recording': patch
'@waveform-playlist/browser': patch
'@waveform-playlist/core': patch
'@dawcore/components': patch
---

A take recorded with playback starts where the playback did, in both editors, in the preview and in the clip. The capture begins before the playback, by some milliseconds or by a whole count-in, and that time was in the clip: the performance landed late by it. The clip's `offset` now skips it. While a count-in is heard the preview is empty, and a take stopped before the bar saves nothing, with an error.

What a take skips stays in its clip's audio, before the `offset`: a trim of the left edge brings it back. `<daw-editor>` cut it off.

The native transport's count-in mode `'recording-only'`, its default, works for the takes of both editors with no call by the app: the engine tells its adapter that a take runs, through the optional `PlayoutAdapter.setRecording(recording)`. The count-in stays off until an app turns it on. The end of a take sends `false`, also to an adapter the app had set by hand.

Engine: `takeLatency()` of the earlier prereleases is `takeSkip()`, and includes the time before the playback; `RecordingTake` has a required `captureStart()`. An arrangement and an engine of an earlier prerelease refuse each other (the attach keys are at `/v10`).

Worklets: each message of the `recording-processor` carries `startTime`, when its first sample was captured, in seconds on the context's clock.

`@dawcore/components` needs `@waveform-playlist/engine` 16.0.0-next.18 or later.
