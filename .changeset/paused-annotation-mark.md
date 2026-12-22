---
'@waveform-playlist/annotations': patch
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

While playback is paused, the playing annotation (`playingAnnotationId`, `aria-current="true"`, the playing look of the box and the list row) is the one the cursor is in, in both editors: a seek, a selection or an edit of the annotations moves it, and it is none in a gap (#1084). Before, it stayed in the React editor on the annotation playback was paused in until playback ran again; in `<daw-editor>` a seek moved it already, a selection and an edit did not. Stopped, nothing is marked, as before.

`<daw-editor>`: an annotation edge that is being dragged counts for the mark from its release, while paused and while playing, as in the React editor. Before, the mark followed the pointer.

`MediaElementProvider`: a player replaced for the same audio during playback stops playback, and `playingAnnotationId` is now `null` then, as after any other stop.
