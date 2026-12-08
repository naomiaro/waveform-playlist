---
'@dawcore/components': patch
---

A `<daw-editor>` removed from the page aborts its `peaks-src` fetches, as it stops loading audio, so they give back their places among the page's two peaks fetches (#1151). Once it is attached again and has an adapter (the page sets `editor.adapter` again: a removal that disposed the engine let go of it), it fetches the peaks again for each clip still loading that has no preview drawn.
