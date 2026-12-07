---
'@waveform-playlist/ui-components': major
---

`BeatsAndBarsProvider` checks `bpm` and `timeSignature` with core's rules (`isValidTempo`, `meterProblem` at PPQN 192) (#1144). A value that breaks them is no tempo: `useBeatsAndBars()` has a new required field, `hasTempo: boolean`, `false` then, and `SmartScale` draws no beats ticks; a development warning names the prop. `bpm` and `timeSignature` stay as passed, and the provider keeps no copy of an earlier valid value. Before, any value was used: `[4, 6]` or `[33, 4]` drew a beats ruler for a meter that does not exist. Code that builds a `BeatsAndBarsContextValue` itself (a test, a mock) adds `hasTempo`.
