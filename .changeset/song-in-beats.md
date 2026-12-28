---
'@waveform-playlist/core': major
'@waveform-playlist/engine': major
'@waveform-playlist/browser': major
'@waveform-playlist/annotations': major
'@waveform-playlist/playout': major
'@dawcore/components': patch
'@dawcore/midi': patch
'@dawcore/transport': patch
---

A song is counted in beats, quarter notes from 0 in every time signature, and not in ticks (#1234). A beat means the same with every audio engine, and before there is one. How to convert saved data is in the upgrade guide, "The song is counted in beats".

**Breaking (core, engine, browser, annotations, `@dawcore/components`):** a clip has `startBeat` in place of `startTick`, and an annotation `startBeat` and `endBeat` in place of `startTick` and `endTick`. A clip or an annotation that still has ticks is placed by its seconds, with one warning that names the new field.

**Breaking (core):** `createClipFromBeats` takes the place of `createClipFromTicks`, with the `musicalTime` of the arrangement or one `bpm`. `detectMeterChanges(beats, firstBeat)` counts in beats and returns `MeterChange[]`. `isBeatBasedAnnotation` takes the place of `isTickBasedAnnotation`. Removed: `ANNOTATION_LINK_THRESHOLD_TICKS` and `annotationMinDurationTicks`.

**Breaking (engine):** `engine.setTempo(bpm, atBeat)`. `ppqn` is removed from `EngineState` and from the options of `EditorEngine`. A `PlayoutAdapter` has no `ppqn` and no `setPpqn`: `setMusicalTime()` hands it the tempos and time signatures in beats, and an adapter that counts ticks works out its own. Both adapters do; their option `ppqn` stays, their property `ppqn` is removed.

**Breaking (`@dawcore/components`):** `<daw-annotation>` has the attributes `start-beat` and `end-beat`, and `isBeatBased`. `<daw-editor>` has no `ppqn`, `secondsToTicks` or `ticksToSeconds`: give the song its tempos with `editor.arrangement.setMusicalTime()`. Its `meterEntries`, and those of `<daw-ruler>` and `<daw-grid>`, which have no `ppqn` either, are `{ beat, numerator, denominator }`. `ticks-per-pixel` counts 960 to a beat with every adapter: with the Tone.js adapter, which counts 192, the same value draws a beat five times as wide.

An arrangement is complete without an engine. A new tempo moves the clips on their beats, the beat-based annotations and the loop of `useLoop()` at once, before the first engine and between two, and an adapter that counts in other ticks moves nothing. Beat-based annotations can be edited then too.

What is dragged, trimmed or split lands where it was put and no longer on a tick. Places are compared on a grid of 322,560 to the beat, which holds every tick of the usual resolutions and its triplets.

New in core: `notationToBeats('8n.')` and `positionToBeat('2:1:0', musicalTime)`, which read lengths and places as Tone.js writes them, without Tone.js; `tempoOf(musicalTime)`, which gives `beatToSeconds`, `secondsToBeat` and `bpmAt` (`SongTempo`); `MeterChange`, `CreateClipOptionsBeats`, `BEAT_UNITS_PER_QUARTER`, `BEAT_LIMIT`, `beatUnits`, `beatOfUnits`, `tickOfBeatUnits`, `beatProblem`, `meterChangesProblem`, `musicalTimeProblem`, `changedBeatBasedAnnotation`.

`Transport` of `@dawcore/transport` still counts in its own ticks. With a time signature that its ppqn cannot count, it plays on with a metronome in 4/4 and a warning.
