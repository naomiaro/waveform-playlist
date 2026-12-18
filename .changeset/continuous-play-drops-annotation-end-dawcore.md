---
'@dawcore/components': patch
---

`<daw-editor>`: switching `continuous-play` on on the `<daw-annotation-track>` whose annotation is playing drops the annotation's end and reschedules playback without an end, matching the React editor (#1271). It also ends the annotation play, so a subsequent Pause, `continuous-play` off and Play resumes as a plain play rather than stopping at the old annotation's end; a Stop returns the cursor to where the play began. Switching `continuous-play` off during playback leaves playback untouched, and switching it on during any other play (plain, selection, or an annotation from another track) changes nothing.
