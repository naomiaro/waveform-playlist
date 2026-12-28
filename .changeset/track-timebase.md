---
'@waveform-playlist/core': major
'@waveform-playlist/engine': major
'@waveform-playlist/browser': major
'@dawcore/components': patch
---

A track says what its clips hold on to when the tempo changes: `timebase: 'seconds'`, they stay where they are, or `timebase: 'beats'`, they stay on their beats. In `createTrack`, `audioTrack` and `arrangement.updateTrack`, and in `<daw-editor>` as `<daw-track timebase>`, its `timebase` property, `addTrack()` and `updateTrack()`. Setting it moves nothing: the next tempo change goes by it.

**Breaking: audio stays where it is when the tempo changes.** An audio track without a `timebase` goes by the engine's new option `audioTimebase`, which is `'seconds'`; `engine.setAudioTimebase('beats')` changes it. Before, its clips moved to their beats. `<daw-editor>` takes seconds in `scale-mode="temporal"` and beats in `scale-mode="beats"`. MIDI tracks stay on their beats, and the arrangement refuses `timebase: 'seconds'` on one (a `TypeError`); `<daw-editor>` ignores it with a warning.

**Breaking: on a track placed by beats only the beat counts.** A clip offered with a changed `start` and the `startBeat` it had stays where it was, with a warning in development. Before, it went to the new `start` until the next tempo change. On a track placed by seconds, `start` places the clip and its `startBeat` is worked out, whatever beat is given beside it. `moveClip(clipId, delta)`, which moves a clip by `delta` seconds, works on both.

Peer ranges: `@waveform-playlist/engine` asks for `@waveform-playlist/core` `>=15.0.0-next.52`, and `@dawcore/components` for that and `@waveform-playlist/engine` `>=16.0.0-next.26`.

New in core: the type `Timebase`, `isTimebase`, `timebaseOf(track, audioDefault)` and `assertTimebase(track)`. The entries of `editor.tracks` have a required field `timebase` (`null` when the track does not say).
