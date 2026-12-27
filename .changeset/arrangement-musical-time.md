---
'@waveform-playlist/core': minor
'@waveform-playlist/engine': major
'@waveform-playlist/playout': major
'@waveform-playlist/browser': minor
'@dawcore/transport': patch
'@dawcore/components': patch
---

The arrangement owns the tempos and time signatures, and nothing else keeps them. `arrangement.musicalTime` reads them, before the first engine, while one plays and between two, and `arrangement.setMusicalTime({ tempos, meters })` replaces them; the clips and the loop move with their beats. `createArrangement` and `useCreateArrangement` take them as the option `musicalTime`. It is no undo step. `engine.setTempo()` and the `bpm`, `timeSignature` and `meterEntries` of `<daw-editor>` ask the arrangement.

**The Tone.js adapter plays several tempos and ramps:** clips, MIDI notes, the loop, bounded plays and the exported file, as the native transport does. It threw for a tempo at a tick. Tone's own `getTransport().bpm` does not follow the arrangement.

**Breaking: a native transport that an engine plays refuses tempos and time signatures of its own.** `transport.setTempo()`, `removeTempo()`, `clearTempos()`, `setMeter()`, `removeMeter()` and `clearMeters()` throw an error that names `arrangement.setMusicalTime()`. The clips stayed where they were drawn, while the transport played them elsewhere. What was set on an adapter before an engine takes it (`new NativePlayoutAdapter(audioContext, { tempo: 100 })`) is replaced by the arrangement's, with a warning when it differs. A transport without an engine is as before. While an engine plays it, `tempochange` and `meterchange` come in a microtask, when the arrangement and the engine have the new values too.

**Breaking: a `PlayoutAdapter` is told the tempo and is not asked for it.** `setTempo`, `setMeter`, `ticksToSeconds`, `secondsToTicks`, `secondsToTicksExact` and `previewTempo` are removed from the interface and from both adapters, and so is `Transport.tickToTimeWithTempo()`. The new optional method `setMusicalTime(time | null)` is for an adapter that uses the tempo itself; clips, notes and the loop come in seconds. An adapter that throws there refuses the change, and nothing has changed. To convert, use core's `tempoOf(arrangement.musicalTime, ppqn)`. `Transport.musicalTime` and the adapter's `musicalTime`, which only prereleases had, are removed too.

`engine.setTempo(bpm, atTick)` throws a `RangeError` for a tick that is not a whole number.

In `<daw-editor>`, `timeSignature` and `meterEntries` reach the adapter, so the metronome counts in the meter the ruler shows, and the time signatures of the arrangement are drawn. The editor keeps no tempo and no time signature of its own: `bpm`, `timeSignature` and `meterEntries` read and set those of the arrangement it plays now, with or without an adapter. An arrangement handed in keeps its own, or is at 120 bpm and 4/4 when it has none, also with a `bpm` attribute on the editor: set `editor.bpm` after handing it in. Each new engine went back to the page's `bpm`. `timeSignature` is refused with a warning while there are several time signatures, as `bpm` is for several tempos: clear `meterEntries` first, which leaves the first one. Before the first engine, a `meterEntries` list set at another `ppqn` than the adapter's keeps its ticks when they are bar lines there too, now with a warning. With both `secondsToTicks` and `ticksToSeconds` set, `bpm` reaches no adapter. An annotation edge that is held while the time signature changes goes back, in both editors.

New in core: `tempoOf(musicalTime, ppqn)`, which converts between seconds and ticks. New in engine, for an editor: `musicalTimePpqn(arrangement)`, the ppqn those ticks are counted in.

**Breaking:** `TempoMap` and the types `TempoEntry` and `SetTempoOptions` moved from `@dawcore/transport` to `@waveform-playlist/core`, where ticks are plain numbers. `@dawcore/transport` does not export them any more.

Peer ranges: `@waveform-playlist/engine` asks for `@waveform-playlist/core` `>=15.0.0-next.48`, `@waveform-playlist/playout` for engine `>=16.0.0-next.22`, and `@dawcore/components` for both and for `@dawcore/transport` `>=0.0.18-next.51`, the first versions with this.
