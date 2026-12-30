---
'@waveform-playlist/ui-components': minor
---

`WaveformFrame` takes `aria-label` and `aria-labelledby`: with either the outermost element is a `role="group"` of that name (#481); without them nothing changes. `BaseControlButton` with `aria-pressed` is drawn as a toggle: filled while on, outlined while off (in forced colours, the system's highlight while on). The outlined state uses the theme's `buttonBackground` as the colour of the word, so a gradient there does not work for a toggle. The canvases of `Channel`, `PianoRollChannel`, `SpectrogramChannel` and `SpectrogramLabels` and the icon of `TrackMenu`'s button are hidden from assistive technology, which announced each as an unnamed canvas or image.

In forced colours an app's own colours no longer replace the system's where those tell the state of a control, whatever the app's rule weighs: `BaseButton`, `BaseControlButton`, `BaseSelect`, `BaseSelectSmall`, `BaseSlider`, and the Mute, Solo, Volume and Pan of the track controls. In v18 only the selects and the sliders drew themselves in system colours, and an app's class won over those. What tells no state (a slider's border) stays the app's. Outside forced colours nothing changes.
