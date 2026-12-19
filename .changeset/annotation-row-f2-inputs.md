---
'@waveform-playlist/annotations': patch
'@waveform-playlist/browser': patch
---

F2 in a custom row of the annotation list (the child function of `<AnnotationList>`, `renderAnnotationItem` of `AnnotationText`) also moves focus to an `input`, `select`, `textarea` or link, whichever element that can take focus comes first in the row. Before, it looked only for a `button` or a `[contenteditable="true"]` element, so a row with none of these two could not be entered with the keyboard, and in a row with both kinds F2 passed over an input that came before the button.
