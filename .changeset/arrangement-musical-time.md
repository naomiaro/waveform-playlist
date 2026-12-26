---
'@waveform-playlist/core': minor
'@waveform-playlist/engine': minor
'@waveform-playlist/browser': minor
'@dawcore/transport': patch
'@dawcore/components': patch
---

The arrangement owns the tempos and time signatures. `arrangement.musicalTime` reads them, before the first engine, while one plays and between two, and `arrangement.setMusicalTime({ tempos, meters })` replaces them; the clips and the loop move with their beats. `createArrangement` and `useCreateArrangement` take them as the option `musicalTime`. It is no undo step. An adapter with one tempo (Tone.js) refuses several while it plays.

A tempo or a time signature that the app sets on the native transport itself (`adapter.transport.setTempo()`, `clearTempos()`, `setMeter()`) is followed by the engine and both editors: the clips, the loop and the annotations move, and `engine.getState().bpm` and `editor.bpm` read it. They stayed where they were drawn, while the transport played them elsewhere.

New for audio adapters: the optional method `onMusicalTimeChange(callback)` of `PlayoutAdapter`, which `NativePlayoutAdapter` has.

In `<daw-editor>`, `timeSignature` and `meterEntries` reach the adapter, so the metronome counts in the meter the ruler shows, and a time signature set on the transport or held by the arrangement is drawn. `timeSignature` does not replace several time signatures that the page did not set itself: it is refused with a warning, as `bpm` is for several tempos. An annotation edge that is held while the time signature changes goes back, in both editors.

New in core: `tempoOf(musicalTime, ppqn)`, which converts between seconds and ticks.

**Breaking:** `TempoMap` and the types `TempoEntry`, `SetTempoOptions` and `TempoMapInternalToken` moved from `@dawcore/transport` to `@waveform-playlist/core`, where ticks are plain numbers. `@dawcore/transport` does not export them any more.
