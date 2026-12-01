---
'@waveform-playlist/browser': patch
---

`useAnnotationKeyboardControls` (and `<KeyboardShortcuts annotations />`) scrolls the waveform only when an arrow key, Home or End selects an annotation, to the annotation it selected (#824). Until now an effect scrolled to the active annotation whenever it changed: as playback moved from one annotation to the next with continuous play on, on a click on a box or a row, after every change to the annotation store and after every zoom, also with `enabled: false` (so `<KeyboardShortcuts playback />` without `annotations` still followed the annotations during playback). `scrollToAnnotation(id)` is unchanged.
