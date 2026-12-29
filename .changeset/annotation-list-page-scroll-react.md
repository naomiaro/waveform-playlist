---
'@waveform-playlist/annotations': patch
---

The annotation list no longer scrolls the page in Firefox when an annotation is selected or playback moves on to the next one. Only the list scrolls, as in the other browsers and as `scrollActiveContainer="nearest"` (the default) says. The page follows only a row that has the focus.

The list now jumps to the row at once, as `<daw-annotation-list>` does. Before, it scrolled there smoothly, also for a user who asked the system for less motion.
