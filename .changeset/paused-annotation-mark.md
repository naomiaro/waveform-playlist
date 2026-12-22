---
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

While playback is paused, the playing annotation (`playingAnnotationId`, `aria-current="true"`, the playing look of the box and the list row) is the one the cursor is in, in both editors: a seek, a selection or an edit of the annotations moves it, and it is none in a gap (#1084). Before, it stayed on the annotation playback was paused in until playback ran again. Stopped, nothing is marked, as before.

`MediaElementProvider`: a player replaced for the same audio during playback stops playback, and `playingAnnotationId` is now `null` then, as after any other stop.
