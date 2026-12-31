---
'@waveform-playlist/engine': patch
'@waveform-playlist/playout': patch
'@dawcore/components': patch
'@dawcore/react': patch
---

Published so that the `next` builds of these packages carry the peer ranges that admit the prereleases of their peers: `@waveform-playlist/core` for the engine, `@waveform-playlist/engine` for playout, and both, with `@dawcore/transport`, `@dawcore/midi`, `@dawcore/wam` and `@dawcore/faust`, for `@dawcore/components`. With the ranges of the stable versions, npm refuses an install from `next` that names such a peer (`ERESOLVE`), and gives one that does not a second, stable copy of the peer. Nothing changes for a stable install of these three.

`@dawcore/react` writes the ranges on its optional peers `@waveform-playlist/playout` and `@waveform-playlist/media-element-playout` the same way. They admit the stable versions that `^15.0.1` admitted in 1.0.0.
