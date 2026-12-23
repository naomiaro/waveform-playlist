---
'@waveform-playlist/core': minor
'@waveform-playlist/browser': major
'@dawcore/components': patch
'@dawcore/transport': patch
---

`WebAudioProvider`, `MediaElementProvider` and `<daw-editor>` run on one play state (#1341). Whether something plays, what, where it ends and where a Stop returns were kept three times, with small differences.

Core: `createPlayback(port, cursor?)` holds the play state of a player and runs it, `playTransition(state, event, now)` is its rule, `shownPhase` and `isPlayingOrStarting` read it (types `Playback`, `PlaybackPort`, `PlayState`, `Play`, `PlayEvent`, `PlayFacts`, `PlayNews` and others).

A play that waits, for the audio context, an engine or the media player, is shown: `useIsPlaying().isStarting` (a new required field), and `isStarting` with the event `daw-starting` on `<daw-editor>`. Play/Pause says Pause and cancels it, Stop is available, Space and Escape cancel it, and the cursor is at its start at once.

Browser: `setCurrentTime` of `useEditorControls()` is removed: call `seekTo`. `currentTime` is the start of the running play after a `play()`. A Stop, a Pause, a seek or a selection the engine throws on ends playback and goes to `onPlayRefused`; so does a Play after a later engine or player could not be built. The promise of `play()` waits for the start also when there is no engine or player yet. A time that is not finite is ignored with a warning. A Play from rest sends the adapter no `stop()` first. Under `MediaElementProvider` a selection drag at rest seeks the element once, at its release.

`<daw-editor>`: `pause()` and `stop()` send nothing when nothing plays. A call the engine throws on sends `daw-stop` and `daw-error`. A new Play silences the old one at once when the audio context has to start again. `seekTo()` before there is an engine moves the playhead. A play with nothing to wait for sends `daw-play` inside `play()`.

All three: a paused play of an annotation that is paused again while it is being resumed keeps the annotation's end; continuous play switched on while a play of an annotation waits takes its end away; a play that ends where it starts moves the cursor and plays nothing.

`NativePlayoutAdapter.init()` also resumes an `interrupted` audio context, which is what WebKit reports before a click. Before, it went on without waiting, and `daw-play` was sent before the audio ran.
