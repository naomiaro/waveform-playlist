---
'@waveform-playlist/core': minor
'@waveform-playlist/ui-components': patch
'@waveform-playlist/annotations': patch
'@waveform-playlist/spectrogram': patch
'@dawcore/components': patch
---

One focus ring in both editors: solid, 3 px wide, in the theme's text colour (`textColor`, `--daw-controls-text`), on every control, clip and annotation box and on the timeline. dawcore's annotation boxes and list have it in `--daw-annotation-text-color`, and its transport buttons, time format select and clip panel in the colour of their own text. `annotationTextItemActiveColor` no longer colours the ring of the annotation list's id and text fields. A focused clip's name moves down 4 px, off the ring. In both editors the scroll area and its ring have a parent of their own, inside the view's root.
