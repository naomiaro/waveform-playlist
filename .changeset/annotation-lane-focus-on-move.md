---
'@dawcore/components': patch
---

A `<daw-annotation-track>` moved within its `<daw-editor>` with `moveBefore()` keeps its lane, and the focus on an annotation in it. Before, the editor drew a new lane and the focus was lost. A move with `insertBefore()` or `append()` still draws a new lane and loses the focus, as for any element of the page.
