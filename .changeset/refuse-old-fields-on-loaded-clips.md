---
'@waveform-playlist/engine': patch
---

The arrangement also refuses a loaded clip that gives a value for `startSample`, `durationSamples`, `offsetSamples` or `sourceDurationSamples` beside its times in seconds: a `TypeError` from `createArrangement`, `setTracks`, `addTrack`, `updateTrack` and `addClip`, with the message a loading clip gets (`… startSample is no longer a clip field; give start, offset and duration in seconds`). Nothing reads those fields, so the clip sat where its seconds said whatever they held. A field that is `undefined` or `null` is not given.
