---
'@waveform-playlist/engine': patch
---

`new EditorEngine()` ignores a `ppqn` (the adapter's or its own option) of 2^53 or more, as core, `@dawcore/transport` and `<daw-editor>` refuse it, with the warning it gives any other invalid one; the warning now reads "is not a whole number from 1 to 2^53 - 1" (it was "is not a whole number of 1 or more") (#1144).
