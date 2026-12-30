---
'@waveform-playlist/annotations': minor
---

The edge handles of `AnnotationBox` are pointer targets of 24 px (WCAG 2.5.8; they were 8 px) in a box of 72 px or more, and shrink in a shorter one, to 8 px at 40 px (#1111, core's `annotationHandleWidth`). They look as before. A click on a handle that drags nothing calls `onClick`, as a click on the rest of the box does; it did nothing. So does a press on one that is released on the other.
