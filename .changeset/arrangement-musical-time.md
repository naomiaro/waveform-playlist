---
'@waveform-playlist/core': minor
'@waveform-playlist/engine': major
'@waveform-playlist/playout': major
'@waveform-playlist/browser': minor
'@dawcore/transport': patch
'@dawcore/components': patch
---

The arrangement owns the tempos and time signatures, and nothing else keeps them. `arrangement.musicalTime` reads them, before the first engine, while one plays and between two, and `arrangement.setMusicalTime({ tempos, meters })` replaces them; the clips that are placed by beats, the loop, the selection and the cursor move with their beats, only while nothing plays or records. `createArrangement` and `useCreateArrangement` take them as the option `musicalTime`. It is no undo step unless you pass `{ undoable: true }`. `engine.setTempo()` and the `bpm`, `timeSignature` and `meterEntries` of `<daw-editor>` ask the arrangement.

**The Tone.js adapter plays several tempos and ramps:** clips, MIDI notes, the loop, bounded plays and the exported file, as the native transport does. It threw for a tempo after the start.

**Breaking: a native transport that an engine plays refuses tempos and time signatures of its own.** `transport.setTempo()`, `removeTempo()`, `clearTempos()`, `setMeter()`, `removeMeter()` and `clearMeters()` throw an error that names `arrangement.setMusicalTime()`. The clips stayed where they were drawn, while the transport played them elsewhere. What was set on an adapter before an engine takes it (`new NativePlayoutAdapter(audioContext, { tempo: 100 })`) is replaced by the arrangement's, with a warning when it differs. A transport without an engine is as before. While an engine plays it, `tempochange` and `meterchange` come in a microtask, when the arrangement and the engine have the new values too.

**Breaking: a `PlayoutAdapter` is told the tempo and is not asked for it.** `setTempo`, `setMeter`, `ticksToSeconds`, `secondsToTicks`, `secondsToTicksExact` and `previewTempo` are removed from the interface and from both adapters, and so is `Transport.tickToTimeWithTempo()`. The new optional method `setMusicalTime(time | null)` is for an adapter that uses the tempo itself; clips and the loop come in seconds, the notes of a MIDI clip in beats (core's `timedNotes()` gives their seconds). An adapter that throws there refuses the change, and nothing has changed. To convert, use core's `tempoOf(arrangement.musicalTime)`.

In `<daw-editor>`, `timeSignature` and `meterEntries` reach the adapter, so the metronome counts in the meter the ruler shows, and the time signatures of the arrangement are drawn. The editor keeps no tempo and no time signature of its own: `bpm`, `timeSignature` and `meterEntries` read and set those of the arrangement it plays now, with or without an adapter. An arrangement handed in keeps its own, or is at 120 bpm and 4/4 when it has none, also with a `bpm` attribute on the editor: set `editor.bpm` after handing it in. Each new engine went back to the page's `bpm`. `timeSignature` is refused with a warning while there are several time signatures, as `bpm` is for several tempos: clear `meterEntries` first, which leaves the first one. An annotation edge that is held while the time signature changes goes back, in both editors.

New in core: `tempoOf(musicalTime)`, which converts between seconds and beats.

**Breaking:** `TempoMap` and the types `TempoEntry` and `SetTempoOptions` moved from `@dawcore/transport` to `@waveform-playlist/core`, where ticks are plain numbers. `@dawcore/transport` does not export them any more.
