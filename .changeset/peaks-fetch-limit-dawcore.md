---
'@dawcore/components': patch
---

A `<daw-editor>` removed from the page aborts its `peaks-src` fetches, as it stops loading audio, so they give back their places among the page's two peaks fetches (#1151). When it is attached again, it fetches the peaks again for each clip still loading that has no preview drawn.
