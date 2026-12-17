---
'@dawcore/components': patch
---

A clip's trim handles are drawn as the React editor's, and can be seen on the default colours (#818). Under the pointer a handle draws a solid line of the new `--daw-clip-boundary-color` (default `#aa611e`, a burnt orange) on the clip's edge, 2 px wide (core's `CLIP_BOUNDARY_LINE_WIDTH`), and once a drag has started (past the drag threshold) the same line 4 px wide (`CLIP_BOUNDARY_DRAG_LINE_WIDTH`). A press that has not started a drag keeps the 2 px line: the handle carries a `pressed` class until the press ends, since the timeline captures the pointer and the handle loses `:hover`; nothing is drawn beside it. The line is 3:1 against the clip's colours on its inner side; its outer side borders the row, the grid or the next clip, and is not held to 3:1. It drew a see-through white fill, 1.65:1 against the default bars (2.17:1 dragged). In forced colours the line is `Highlight` (core's `FORCED_SYSTEM_COLORS.clipBoundary`), and the property is not read.

So that the line is 3:1 against everything a clip draws on its inner side (the bars, the track background around them, a selected row, the clip header, the piano roll), the bars and notes are a brighter incandescent amber; each pair they are in gains contrast, but one:

- `--daw-wave-color` `#c49a6c` → `#ffc47a`: the bars 6.20:1 → 10.16:1 against the track background, 5.80:1 → 9.52:1 on a selected row. `--daw-ruler-color` keeps `#c49a6c`.
- `--daw-piano-roll-note-color` `#2a7070` → `#ffc47a` and `--daw-piano-roll-selected-note-color` `#3d9e9e` → `#ffe6c4`: 2.96:1 → 10.91:1 and 5.35:1 → 14.11:1 against the piano roll's background. A selected track's notes against an unselected track's: 1.80:1 → 1.29:1.

One press at a time on the timeline, as in the React editor (#818): a clip move or trim, or a seek or selection press. Only a primary pointer's main button presses: a right press, a pen's barrel button or a second finger does nothing (a right press used to seek, and on a clip to arm a move). A press of another pointer type during one (a pen or a touch during a mouse press) is ignored; it used to start a second gesture that took over the first, whose handle kept its pressed look after both were released. A press of the same type means the old pointer is gone, so the old press is cancelled and the new one handled. Only a press's own pointer moves and ends it (another pointer's release ended a seek or selection press), its release also counts outside the timeline, and losing its pointer capture cancels it.

A track slider's track, `--daw-controls-slider-track`, is `rgba(255, 255, 255, 0.36)` (was `0.12`): 3.30:1 against the default controls background (was 1.42:1), and the thumb (`--daw-controls-text`) 3.55:1 against it, so the track's extent and the thumb's position are both 3:1 (WCAG 1.4.11).

The peer range on `@waveform-playlist/core` is now `>=14.1.0-next.4 <15.0.0-0 || >=15.0.0-0 <16.0.0-0`: the handles read `CLIP_BOUNDARY_LINE_WIDTH`, `CLIP_BOUNDARY_DRAG_LINE_WIDTH` and `FORCED_SYSTEM_COLORS.clipBoundary`, which 14.1.0-next.3 and earlier do not have.
