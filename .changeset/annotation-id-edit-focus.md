---
'@waveform-playlist/annotations': patch
---

Editing an annotation's id in the list keeps its row. Enter in the id field gives focus back to the row, Tab moves it to the row's next field or button, and a click goes to what was clicked. Before, the row was replaced under its new id: focus went to the page, and a click on one of the row's action buttons straight from the edited id did nothing.

F2 in a custom row (the child function of `<AnnotationList>`, `renderAnnotationItem` of `AnnotationText`) moves focus to the first button or editable element that can take focus. Before, a disabled first button kept focus on the row.
