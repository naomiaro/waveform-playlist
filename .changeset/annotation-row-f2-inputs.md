---
'@waveform-playlist/annotations': patch
'@waveform-playlist/browser': patch
---

F2 in a custom row of the annotation list (the child function of `<AnnotationList>`, `renderAnnotationItem` of `AnnotationText`) also moves focus to an `input`, `select`, `textarea` or link, whichever element that can take focus comes first in the row. Before, it looked only for a `button` or a `[contenteditable="true"]` element, so a row without a usable one could not be entered with the keyboard, and in a row with both, F2 passed over the input.
