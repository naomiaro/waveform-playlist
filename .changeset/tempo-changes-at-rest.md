---
'@waveform-playlist/core': minor
'@waveform-playlist/engine': major
'@waveform-playlist/browser': major
'@waveform-playlist/playout': patch
'@dawcore/components': patch
---

**Breaking: the tempo changes only while nothing plays.** `arrangement.setMusicalTime()` and `engine.setTempo()` throw an `Error` for another tempo while something plays, while a play waits to start and during a take, until its clip is saved; nothing has changed then. `<daw-editor>` ignores a `bpm` with a warning and keeps its value. Pause or stop first. Before, a clip that sounded jumped to its new place on the Tone.js adapter and fell silent until the next clip on the native one, and a take was saved off its beat. Tempos and ramps that are set before Play are played through, and other time signatures are accepted at any time. A tempo change during playback may come once audio can be stretched (https://github.com/naomiaro/waveform-playlist/issues/1384).

**At rest everything keeps its beat:** the paused or stopped cursor, the place Stop returns to and the selection move with the clips and the loop, in both editors and on both adapters. Pause, change the tempo, and Play goes on from the same beat, also when the change comes in a listener of the engine's `'stop'`. They kept their seconds.

**Another time signature during a play leaves the sound alone.** After any edit or tempo change since the last full send, it sent the adapter every track again, which stopped or restarted what sounded.

**An adapter kept for the next engine (`engine.dispose({ keepAdapter: true })`) does not go on looping.** With the loop on, the next engine played the old loop while its `isLoopEnabled` was `false`.

New: the event `tempoChanged` of core's `PlayEvent`, and the optional `followTempo(moved)` of an engine's `ArrangementPlayback`, for a player that keeps places in seconds.

Peer ranges: `@waveform-playlist/engine` asks for `@waveform-playlist/core` `>=15.0.0-next.48`, `@waveform-playlist/playout` for engine `>=16.0.0-next.23`, and `@dawcore/components` for core `>=15.0.0-next.49`, engine `>=16.0.0-next.23` and `@dawcore/transport` `>=0.0.18-next.51`.
