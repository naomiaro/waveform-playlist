---
'@waveform-playlist/ui-components': minor
---

`WaveformFrame` takes `aria-label`: with it the outermost element is a `role="group"` of that name (#481); without it nothing changes. The canvases of `Channel`, `PianoRollChannel`, `SpectrogramChannel` and `SpectrogramLabels` and the icon of `TrackMenu`'s button are hidden from assistive technology, which announced each as an unnamed canvas or image.
