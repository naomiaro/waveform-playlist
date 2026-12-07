---
'@waveform-playlist/browser': patch
---

`useSnapFunction` (and so `ClipInteractionProvider`'s `snap`) gives no snap for a musical value, and for `'smart'` in beats mode, under a `BeatsAndBarsProvider` with no tempo (`hasTempo` false: a `bpm` or `timeSignature` that breaks core's rules) (#1144). Time values and `'smart'` in temporal mode still snap.
