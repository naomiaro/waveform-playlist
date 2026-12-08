---
'@waveform-playlist/engine': patch
---

The engine's ppqn check narrows with `typeof value === 'number'` before `isValidPpqn`, which now returns `boolean` rather than a type guard (#1158). The same values are taken and ignored as before.
