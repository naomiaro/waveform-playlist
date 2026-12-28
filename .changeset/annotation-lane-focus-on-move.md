---
'@dawcore/components': patch
---

A `<daw-annotation-track>` moved in the page with `moveBefore()` keeps its lane, and the focus on an annotation in it. Before, `<daw-editor>` drew a new lane and the focus was lost. A move with `insertBefore()` or `append()` still draws a new lane and loses the focus, as for any element of the page.
