---
'@waveform-playlist/browser': minor
---

`<Waveform />`, `<WaveformEditor />` and `<WaveformRoot>` are a `role="group"` named by their new `aria-label` prop (default `Audio editor`), as `<daw-editor>` is (#481): give each view on a page its own name. The icons beside the volume slider are hidden from assistive technology.

The edge handles of the annotation boxes are 24 px wide (#1111), and a click on one that drags nothing selects and plays the annotation.
