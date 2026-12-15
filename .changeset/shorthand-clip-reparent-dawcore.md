---
'@dawcore/components': patch
---

`<daw-editor>`: a `<daw-track src>` shorthand keeps its clip when the editor is removed and put back or reparented (#990). On reconnect the editor took every clip with no `<daw-clip>` element in the editor for one the page had removed while it was detached, and the shorthand's clip has no element, so it was removed. The same held for a clip `editor.addClip()` gave a `<daw-track>` still waiting to enter: it is kept now too.
