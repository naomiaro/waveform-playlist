---
'@waveform-playlist/engine': patch
---

Published so that the `next` builds of the engine carry the peer range that admits the prereleases of `@waveform-playlist/core`. With the range of 16.0.0, npm refused an install from `next` that named core (`ERESOLVE`), and gave one that did not a second, stable copy of core for the engine. Nothing changes for a stable install.
