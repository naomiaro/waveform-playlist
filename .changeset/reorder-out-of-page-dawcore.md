---
'@dawcore/components': patch
---

`<daw-editor>`: a `<daw-track>` the page moves while the editor is out of the document, or in the same task just before the editor is moved or removed, is reordered in the arrangement too, one undo step, as a move in the page is (#992). The editor kept the old order while the DOM had the new one.

While an arrangement of the app is set (`editor.arrangement`), a page move of a `<daw-track>` reorders the editor's own arrangement, never the app's, also when the two hold the same track ids. Before, a move in the page reordered the app's arrangement when it held a track with the same id; any other move did nothing.

A `<daw-clip>` that `editor.removeClip()` took out and the page put back, just before the editor is moved or while it is out of the document, is the page's again: a later removal of it by the page is no undo step.
