---
'@waveform-playlist/browser': patch
---

`MediaElementProvider`: an annotation that starts inside the highlighted selection and ends where the selection ends is played as the selection, as under `WebAudioProvider` and in `<daw-editor>`. Continuous play switched on during that play leaves its end, and a Stop or the end returns the cursor to the selection's start. Before, continuous play took the end away, and the cursor returned to the annotation's start.
