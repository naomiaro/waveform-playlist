---
'@waveform-playlist/browser': patch
---

`useAnnotationKeyboardControls` (and `<KeyboardShortcuts annotations />`) scrolls the waveform only when an arrow key, Home or End (or a call of the returned `selectPrevious`, `selectNext`, `selectFirst`, `selectLast`) selects an annotation, to the annotation it selected (#824). Until now an effect scrolled to the active annotation whenever it changed: whenever playback changed it (moving on to the next annotation with continuous play on or during a selection play, or taking the annotation under the playhead when none was active), on a click on a box or a row, after every change to the annotation store and after every zoom, also with `enabled: false` (so `<KeyboardShortcuts playback />` without `annotations` still followed the annotations during playback). `scrollToAnnotation(id)` is unchanged.
