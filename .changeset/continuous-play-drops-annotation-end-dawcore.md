---
'@dawcore/components': patch
---

`<daw-editor>`: switching `continuous-play` on on the `<daw-annotation-track>` whose annotation is playing drops the annotation's end and reschedules playback without an end, matching the React editor (#1271). It also ends the annotation play, so a subsequent Pause, `continuous-play` off and Play resumes as a plain play rather than stopping at the old annotation's end; a Stop returns the cursor to where the play began. The same holds for a play that is still starting when it is switched on (`playActive()` and `continuousPlay = true` in one task, or a first play that waits for the audio context): it starts with no end. Switching `continuous-play` off during playback leaves playback untouched, and switching it on during any other play (plain, selection, or an annotation from another track) changes nothing.

A Stop after `setSelection()` or a selection drag during a play of an annotation returns the cursor to where that play began, also when the play was paused and resumed, or `continuous-play` was switched on, part-way in. Before, it returned to the position of the resume.
