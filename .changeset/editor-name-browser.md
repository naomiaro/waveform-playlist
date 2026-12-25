---
'@waveform-playlist/browser': minor
---

`<Waveform />`, `<WaveformEditor />` and `<WaveformRoot>` are a `role="group"` named by their new `aria-label` prop (default `Audio editor`) or by the element their new `aria-labelledby` prop points at, as `<daw-editor>` is (#481): give each view on a page its own name. The icons beside the volume slider are hidden from assistive technology.

`LoopButton` is a toggle: its label is always `Loop` (`children` replace it), `aria-pressed` holds the state, and it is filled while looping is on and outlined while it is off. It showed `Loop On` or `Loop Off`, and its tooltips `Enable loop` and `Disable loop` are gone.

The edge handles of the annotation boxes are 24 px wide (#1111), and a click on one that drags nothing selects and plays the annotation.
