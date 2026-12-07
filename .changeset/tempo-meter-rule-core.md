---
'@waveform-playlist/core': minor
---

New: the tempo and meter rules of both editors and `@dawcore/transport`, in one place (#1144). `isValidTempo(bpm)` is true for a finite number above 0. `meterProblem(numerator, denominator, ppqn)` says why a meter is not one, or returns `null`: a whole numerator from 1 to 32 over a power of 2 up to 32, whose beat (`ppqn * 4 / denominator`) is a whole number of ticks. `meterEntriesProblem(entries, ppqn)` does the same for a list of meter changes: at least one entry, each a valid meter, the first at tick 0, ticks strictly increasing, and each later entry on a bar line of the entry before it; a list that would need sorting or moving is refused, not fixed. The `meterEntries` parameters of `computeMusicalTicks`, `ticksToBarBeat`, `snapTickToGrid` and `snapSampleToBeats` take `readonly MeterEntry[]`.
