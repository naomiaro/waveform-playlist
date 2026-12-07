---
'@dawcore/components': patch
---

`<daw-editor>` checks its meter with core's rule (#1144). `timeSignature` takes a whole numerator from 1 to 32 over a power of 2 up to 32 whose beat is a whole number of ticks at `ppqn`; `meterEntries` takes a list whose first entry is at tick 0, whose ticks increase, and whose every later entry is on a bar line of the one before. Anything else is ignored with a warning and the old value is kept; nothing is sorted or moved. `null` sets 4/4 for `timeSignature`; `null`, `undefined` and `[]` clear `meterEntries`. Both keep a frozen copy and are typed `readonly`. A `ppqn` (attribute or property) the meter cannot use is ignored with a warning. The adapter's `ppqn` wins: a `meterEntries` list that does not fit it is cleared, and a `timeSignature` that does not fit it becomes 4/4, each with a warning. The peer range on `@waveform-playlist/core` starts at 14.0.0-next.2, the first version with `meterProblem` and `meterEntriesProblem`.
