---
'@waveform-playlist/core': major
'@waveform-playlist/engine': major
'@waveform-playlist/browser': major
'@dawcore/components': patch
---

A track says what its clips hold on to when the tempo changes: `timebase: 'seconds'`, they stay where they are, or `timebase: 'ticks'`, they stay on their beats. In `createTrack`, `audioTrack` and `arrangement.updateTrack`, and in `<daw-editor>` as `<daw-track timebase>`, its `timebase` property, `addTrack()` and `updateTrack()`. Setting it moves nothing: the next tempo change goes by it.

**Breaking: audio stays where it is when the tempo changes.** An audio track without a `timebase` goes by the engine's new option `audioTimebase`, which is `'seconds'`; `engine.setAudioTimebase('ticks')` changes it. Its clips moved to their beats. `<daw-editor>` takes seconds in `scale-mode="temporal"` and ticks in `scale-mode="beats"`. MIDI tracks stay on their beats, and `timebase: 'seconds'` on one throws a `TypeError`.

**Breaking: on a track placed by ticks only the ticks count.** A clip offered with a changed `start` and the `startTick` it had stays where it was, with a warning in development. On a track placed by seconds, `start` places the clip and its `startTick` is worked out, whatever tick is given beside it. `moveClip(clipId, seconds)` works on both.

Peer ranges: `@waveform-playlist/engine` asks for `@waveform-playlist/core` `>=15.0.0-next.52`, and `@dawcore/components` for that and `@waveform-playlist/engine` `>=16.0.0-next.26`.

New in core: the type `Timebase`, `isTimebase` and `timebaseOf(track, audioDefault)`. The entries of `editor.tracks` have a required field `timebase` (`null` when the track does not say).
