---
'@dawcore/components': patch
---

When two `<daw-annotation>` elements trade ids in one task, focus in the lane or a `<daw-annotation-list>`, and a list row being edited, stay on their ids, as the selection and the Tab stop memory already did (core's `annotationIdAfterChange`, the rule both editors now share; #1172). Focus and the edit followed the annotation to its new id. A rename whose old id is gone is followed as before.
