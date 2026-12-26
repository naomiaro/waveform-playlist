---
'@waveform-playlist/core': minor
'@waveform-playlist/engine': minor
'@waveform-playlist/browser': patch
'@dawcore/transport': patch
'@dawcore/components': patch
---

A new engine has every tempo and time signature of the arrangement (#1340). They are read from the adapter when an engine is disposed, also those set at a tick or on the native transport itself, and given to the adapter of the next engine, in its ppqn. `WebAudioProvider` builds a new engine for new master effects, `<daw-editor>` when it is inserted again: with the native transport the clips were then played at 120 bpm, or at the one `bpm`, and drawn where they had been. Tempos and time signatures the app gives a new adapter are kept.

New: the optional member `musicalTime` of `PlayoutAdapter`, which `NativePlayoutAdapter` and `Transport` have, and the types `MusicalTime`, `TempoChange` and `TempoInterpolation` in core. An adapter without it (Tone.js) is given one tempo, as before.

**Breaking:** `@dawcore/transport` does not export `TempoInterpolation` any more. Import it from `@waveform-playlist/core`.

**A `bpm` given to an engine or an editor is the tempo its clips play at (#1344).** The clips of an arrangement made at another tempo move to their beats at it, and the engine gives it to the adapter. An arrangement made at 140 bpm in `<daw-editor bpm="100">` was drawn at 140 and played at 100 by the native transport. A timeline with several tempos refuses it, with a warning.

An adapter that throws on the tempos while an engine is built (on the ones it is handed or on a given `bpm`) stops the build: `new EditorEngine()` throws, `WebAudioProvider` calls `onError`, `<daw-editor>` sends `daw-error` with `operation: 'engine'`. The arrangement keeps its tempos for the next adapter.

Clips whose audio is still loading move too, at a given `bpm` and at `setTempo()`, also in the undo steps. They stayed at the seconds they were given while the loaded clips moved. What the tracks hold does not depend on when the audio arrives: a clip whose audio comes after the change is as long as it would have been before it, and is not cut or refused for an overlap that only the tempo made.

At one tempo, counting in another `ppqn` moves no clip; with several, a clip goes with a tempo that the new `ppqn` cannot count the place of, and back again at the first `ppqn` (to within half a tick). An engine that counted in fewer ticks than the one before rounded the ticks for good: after 960, 192 and 960 again, a tempo change could put a clip up to 1.3 ms from its beat (at 120 bpm).

`setTempo()` with the bpm the engine has does nothing only while the clips are where the adapter plays them. After a change on the native transport itself (`transport.clearTempos()`, then `setTempo()` with the first tempo) the clips and the loop stayed at the old tempos. While there are several tempos, `setTempo()` with the first of them is refused with the warning any other bpm gets; it did nothing without a word.

`<daw-editor>` without a `bpm` takes the tempo of its adapter, else of the arrangement, and `editor.bpm` says which. It set 120 before.

`editor.bpm` is the tempo in use: after one that several tempos or the adapter refuse it is still the one there was, and it follows `editor.engine.setTempo()`. It was the number the page had asked for. The text of the `bpm` attribute stays the page's, and a `bpm` that was refused is not given to the next engine.

`engine.getState().bpm` is the tempo at the start of the timeline. A tempo set at a later tick changed it, and `setTempo()` with that same bpm then did nothing.

After a new engine, `setTempo(bpm)` is refused while there are several tempos, as it was on the engine before: give the arrangement those of another song with `arrangement.setMusicalTime()`.

In `<daw-editor>`, tick-based annotations follow a tempo that is set at a tick, and a new adapter.

The peer range of `@waveform-playlist/engine` on `@waveform-playlist/core` is now `>=15.0.0-next.30 <16.0.0-0`, and `@dawcore/components` asks for `@waveform-playlist/engine` `>=16.0.0-next.14 <17.0.0-0` and `@dawcore/transport` `>=0.0.18-next.33 <0.0.19-0`, the first ones that hand the tempos on.
