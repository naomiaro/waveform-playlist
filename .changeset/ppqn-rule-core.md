---
'@waveform-playlist/core': minor
---

New: one ppqn rule, beside `isValidTempo` and `meterProblem` (#1146, #1147). `isValidPpqn(ppqn)` is true for a whole number from 1 to 2^53 - 1; `ppqnProblem(ppqn)` returns why a value is not one ("ppqn must be a whole number from 1 to 2^53 - 1, got 1.5"; a value that is not a number is named with its type), or `null`. `meterProblem` checks the ppqn with it first, and `meterEntriesProblem` once the list is a non-empty array, with the same message as before. The engine, `@dawcore/transport`'s `TempoMap`, `<daw-editor>`'s `ppqn` and `createToneAdapter` use it.
