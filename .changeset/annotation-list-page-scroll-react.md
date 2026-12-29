---
'@waveform-playlist/annotations': patch
---

The annotation list no longer scrolls the page in Firefox when an annotation is selected or playback moves on to the next one. Only the list scrolls, as in the other browsers and as `scrollActiveContainer="nearest"` (the default) says. Only a newly selected row that has the focus and is partly or wholly out of the window brings the page along.

The list now jumps to the row at once, as `<daw-annotation-list>` does. Before, it scrolled there smoothly, also for a user who asked the system for less motion.
