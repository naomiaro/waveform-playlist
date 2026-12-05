---
'@dawcore/components': patch
---

`<daw-annotation-track>`'s `annotationStore` getter types its `subscribe` listener as taking no argument. The core `AnnotationStore`'s listener now gets `{ renamed }`, which the track never gives: a page follows an element's id change through the element, and the track's selection follows it by itself.
