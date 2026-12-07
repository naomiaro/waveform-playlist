---
'@waveform-playlist/playout': patch
---

`createToneAdapter({ ppqn })` throws for a `ppqn` that is not a whole number from 1 to 2^53 − 1 (`0`, `1.5`, `NaN`, `2 ** 53`, a string), before it builds anything, with the rule and the text of `@dawcore/transport`'s `Transport` (core's `meterProblem`): `[waveform-playlist] createToneAdapter: ppqn must be a whole number from 1 to 2^53 - 1, got 1.5` (#1147). Before, it kept such a value while `<daw-editor>` and the engine ignored it with a warning each and used 960, so the adapter converted ticks at another rate than they did. `null` and leaving it out give 192, as before.
