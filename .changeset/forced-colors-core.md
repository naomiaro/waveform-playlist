---
'@waveform-playlist/core': minor
---

New: what both editors draw in forced colours (a high-contrast theme), in one place (#1140). `FORCED_COLORS_QUERY` is the media query, `'(forced-colors: active)'`. `FORCED_SYSTEM_COLORS` (frozen) is the system colour of each part: `waveform`, `pianoRollNote` and `rulerTick` are `CanvasText`, `gridLine` (the timeline grid's lines, both editors and both scale modes) and `fade` are `GrayText`, `playhead`, `selection` and `loopRegion` are `Highlight`. An app can use them to match the editors in parts of its own.
