---
'@dawcore/components': patch
---

A clip's trim handles are drawn as the React editor's, and can be seen on the default colours (#818). Under the pointer and while dragged a handle draws a solid 2 px line of the new `--daw-clip-boundary-color` (default `#9b6f3e`) and a band of it at core's `CLIP_BOUNDARY_HOVER_SHARE` (20 %) or `CLIP_BOUNDARY_DRAG_SHARE` (40 %). It drew see-through white, 1.65:1 against the default bars (2.17:1 dragged). In forced colours the line and band are `Highlight` (core's `FORCED_SYSTEM_COLORS.clipBoundary`), and the property is not read.

So that the line is 3:1 against everything a clip draws under it (the bars, the track and editor backgrounds, a selected row, the clip header, the piano roll), three defaults are paler; each pair they are in gains contrast:

- `--daw-wave-color` `#c49a6c` → `#e6d5c1`: the bars 6.20:1 → 11.09:1 against the track background, 5.80:1 → 10.38:1 on a selected row. `--daw-ruler-color` keeps `#c49a6c`.
- `--daw-piano-roll-note-color` `#2a7070` → `#e6d5c1` and `--daw-piano-roll-selected-note-color` `#3d9e9e` → `#f6e8d6`: 2.96:1 → 11.90:1 and 5.35:1 → 14.16:1 against the piano roll's background. A selected track's notes against an unselected track's: 1.80:1 → 1.19:1.

The peer range on `@waveform-playlist/core` is now `>=14.1.0-next.3 <15.0.0-0 || >=15.0.0-0 <16.0.0-0`: the handles read `CLIP_BOUNDARY_HOVER_SHARE`, `CLIP_BOUNDARY_DRAG_SHARE` and `FORCED_SYSTEM_COLORS.clipBoundary`, which 14.1.0-next.2 does not have.
