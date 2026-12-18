---
'@dawcore/components': patch
---

`<daw-editor>`: a `<daw-track>` the page moves while the editor is out of the document, or in the same task just before the editor is moved or removed, is reordered in the arrangement too, one undo step, as a move in the page is (#992). The editor kept the old order while the DOM had the new one.
