---
'@waveform-playlist/playout': major
'@waveform-playlist/browser': minor
---

**Tone.js's own Transport runs at the tempos of the arrangement.** While an engine plays the Tone.js adapter, what an app schedules on `Tone.getTransport()` in beats (`'4n'`, `'2:0:0'`, a `Tone.Loop`) is on the beats of the clips: under several tempos and glides, through a seek, a pause, a loop and a play with an end. `Transport.timeSignature` is the arrangement's first time signature. Before, the Transport stayed at 120 bpm, and `Transport.position` with it.

**Breaking:** a `bpm` that an app writes on the Transport is put back to the song's, with a warning that names `arrangement.setMusicalTime()`. Tone has it for about 50 ms, and the app's parts are on the beat again within half a second more. The clips no longer move with it. When no engine plays the adapter the Transport is the app's.

**Breaking:** a `position` that an app sets on the Transport during a play, a `stop()` with a `start()` right after it and a `loop` it turns on are undone, with a warning: the song goes on where it was. Seek and loop through the engine or the editor.

**Breaking:** the `ppqn` given to `createToneAdapter()` is also Tone's `Transport.PPQ`, so `'960i'` counts the ticks of a clip's `startTick`. Tone does not convert the parts it has: with something on the Transport already its PPQ stays, with a warning, and the clips are on their beats all the same. Without the option the PPQ is not touched. `useToneAdapter()` takes `ppqn` as well.

**A play with an end is heard to its end.** The sound of `play(start, end)`, of an annotation for example, stopped up to 0.1 s early.

MIDI notes start at their exact time. They were rounded to whole ticks, up to 1.3 ms at 192 ticks and 120 bpm.

A second engine on the page leaves the Transport alone while the first one plays: its pause, stop or seek stopped or moved the first one's play. At rest each keeps its own position.
