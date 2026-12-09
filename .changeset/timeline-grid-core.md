---
'@waveform-playlist/core': minor
---

New: the rules of the timeline grid both editors draw (`<daw-editor grid>`, React's `<WaveformGrid />`).

- `beatStripeRanges(params)` (types `BeatStripeRangeParams`, `BeatStripeRange`): the grid's beat stripes in a pixel range, every other beat counted from each meter segment's first beat, in segments whose beat is 12 px or more and under 512 px. `pixelOf` is the editor's own tick-to-pixel rule (default `Math.round(tick / ticksPerPixel)`), so the stripes fall on that editor's ruler ticks. It was dawcore's, internal.
- `isGridDrawn({ scaleMode, hasTempo })`: whether the grid, when it is asked for, has anything to draw (`'temporal'` always, `'beats'` with a tempo). Both editors make the rows transparent and tint a selected row only while it holds.
- `FORCED_GRID_MINOR_DASH` (`[3, 3]`, frozen): the dash of the grid's minor lines in forced colours. `FORCED_SYSTEM_COLORS.gridLine` is documented as the grid's lines in both scale modes.
- `DEFAULT_EMPTY_TRACKS_HEIGHT` (200): the height of the tracks area with no track, in both editors. `WHOLE_PIXELS_OR_ZERO_RULE`: whole pixels from 0 to `MAX_PIXELS`, for `numberUnder`.

The notes of this release on `FORCED_SYSTEM_COLORS.gridLine` now name the grid of both editors in both scale modes, the note on the meter segments names `beatStripeRanges` among their readers, and the note on the `ppqn` rule says it applies to `<daw-grid>` and `<daw-ruler>` in beats mode.
