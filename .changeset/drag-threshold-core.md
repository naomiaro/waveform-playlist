---
'@waveform-playlist/core': minor
---

The start of a drag, one rule for both editors (#1264, #1287):

- `DRAG_THRESHOLD` (3 CSS px) and `isPastDragThreshold(delta)`: when a press is a drag, for a clip move or trim, an annotation's edge, a selection and a track's grip.
- `TOUCH_HOLD_DELAY` (250 ms), `TOUCH_HOLD_TOLERANCE` (5 CSS px), `leavesTouchHold(dx, dy)` and `TOUCH_HOLD_ACTION`: how a finger holds before it picks an item up, with the touch option of either editor. `movesHeldItem(fromPress, fromHold)`: whether the held item moves, past `DRAG_THRESHOLD` as with a mouse. `CLIP_BOUNDARY_HANDLE_WIDTH` (8) and `CLIP_BOUNDARY_TOUCH_HANDLE_WIDTH` (24): the width of a trim handle without it and with it.
- `isMainButtonPress(event)`: whether a `mousedown` starts a press, the main button with no other one held (#1257).
- `timelinePointerPosition(pointer, snapped, end)`: where a snapped press or drag on the timeline is, held to the timeline drawn.
