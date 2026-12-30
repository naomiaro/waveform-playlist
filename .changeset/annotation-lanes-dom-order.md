---
'@dawcore/components': patch
---

The annotation lanes of `<daw-editor>`, and their rows in the controls column, are in the page's order of the `<daw-annotation-track>` elements, also after one is moved (#979). They kept the order in which the elements had connected.
