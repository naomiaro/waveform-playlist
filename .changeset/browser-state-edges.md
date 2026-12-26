---
'@waveform-playlist/engine': minor
'@waveform-playlist/browser': patch
'@waveform-playlist/core': patch
'@dawcore/components': patch
---

A selected track that `setTracks()` dropped stays selected when another track is changed or removed, until it is back: in `EditorEngine`, `WebAudioProvider` and `<daw-editor>`. Any later removal, undo, redo or `updateTrack()` cleared it. In the engine and the React editor an id that never named a track is kept in the same way.

The React editor's engine keeps the selected track when an app that is told of its removal first brings it back at once. The editor kept it, and the engine held none.

What `arrangement.subscribe()` hands its listener has a new optional field, `removedTrackIds`: the ids of the tracks a removal, an undo, a redo, an abort or a new id took away. `setTracks()` lists none. The engine and both editors clear the selected track by it. The peer range of `@waveform-playlist/engine` on core is now `>=15.0.0-next.39 <16.0.0-0`, and `@dawcore/components` needs engine 16.0.0-next.19.

An arrangement and the engine that plays it must come from the same version of `@waveform-playlist/engine`, or from two that share the arrangement's attach keys: these are at `/v11` now, and an arrangement made by an earlier version is refused (`isArrangement()` is `false`, and `new EditorEngine({ arrangement })` throws). The errors that refuse an arrangement now name this cause, in the engine and in `<daw-editor>`.

The Tone.js effects chorus, tremolo, auto panner and auto filter wait for a suspended `AudioContext` to run before they start to modulate, so that adding one before the first click no longer logs Tone's warning that the context is suspended. Phaser and vibrato still log it with Tone.js 15.1.22; with 15.5 no effect does.
