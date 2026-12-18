---
'@dawcore/components': patch
---

`<daw-editor>`: switching `continuous-play` on on the `<daw-annotation-track>` whose annotation is playing drops the annotation's end and reschedules playback without an end, matching the React editor (#1271). It also ends the annotation play, so a subsequent Pause, `continuous-play` off and Play resumes as a plain play rather than stopping at the old annotation's end; a Stop returns the cursor to where the play began. The same holds for a play that is still starting when it is switched on (`playActive()` and `continuousPlay = true` in one task, or a first play that waits for the audio context): it starts with no end. Switching `continuous-play` off during playback leaves playback untouched, and switching it on during any other play (plain, selection, or an annotation from another track) changes nothing.

A Stop after `setSelection()` or a selection drag during a play of an annotation returns the cursor to where that play began. Before, after a Pause and a Play, it returned to the position of the resume.

A play of the highlighted selection (one that starts in the selection and ends at its end, a play of an annotation included) ignores `continuous-play`, and a Stop, or its end, returns the cursor to the selection's start, as in the React editor.

A `stop()`, a `pause()`, a newer `play()`, and during another play a `seekTo()` or a click on the timeline cancel a play that is still starting. Before, `playActive(); editor.stop()` started playing after the Stop. While nothing is playing, the cursor is at a play's start as soon as the play is asked for, so a cancelled play leaves it there and a newer `play()` goes on from there. A refused play leaves it there too, and ends a play that was running. An editor taken out of the page starts nothing either.

`play()` with a start that is not a finite number, or an end that is `NaN`, warns and does nothing, as in the React editor. Before, it reached the adapter.

The mark of the playing annotation (`aria-current`) moves only while the editor plays; a Pause keeps it, a Stop or a refused play removes it. Before, a seek while nothing played moved it too.

A restart the adapter refuses (after a click on the timeline, `seekTo()` or `splitAtPlayhead()`) ends playback with `daw-stop` and `daw-error`, the cursor where the play was to go on; so does a refused resume of a paused play. Before, the click sent neither, `seekTo()` sent no `daw-stop`, and `splitAtPlayhead()` threw. The split is made also when the adapter refuses to stop for it; before, it was not.

The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.8 <16.0.0-0`, the first core with `isSelectionPlay`.
