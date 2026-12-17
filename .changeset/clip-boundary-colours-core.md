---
'@waveform-playlist/core': minor
---

New: how both editors draw a clip's trim handles (#818). A handle draws a line of its colour on the clip's edge and nothing beside it: `CLIP_BOUNDARY_LINE_WIDTH` (2) is the line's width in CSS pixels under the pointer, `CLIP_BOUNDARY_DRAG_LINE_WIDTH` (4) while the handle is dragged. `FORCED_SYSTEM_COLORS.clipBoundary` is `'Highlight'`, the handle's line in forced colours.
