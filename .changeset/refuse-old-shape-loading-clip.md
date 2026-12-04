---
'@waveform-playlist/engine': patch
---

The arrangement refuses a loading clip in the shape from before clip times were seconds. A clip that names a `src`, has no audio and gives a value for `startSample`, `durationSamples`, `offsetSamples` or `sourceDurationSamples` throws a `TypeError` from `createArrangement`, `setTracks`, `addTrack`, `updateTrack` and `addClip`, before anything changes (`… startSample is no longer a clip field; give start, offset and duration in seconds`). It was accepted, and loaded at 0 with its whole source, because a loading clip is made from `start`, `offset` and `duration` in seconds. A field that is `undefined` or `null` is not given, and a leftover `sampleRate` is ignored.
