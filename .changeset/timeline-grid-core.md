---
'@waveform-playlist/core': minor
---

New: the rules of the timeline grid both editors draw (`<daw-editor grid>`, React's `<WaveformGrid />`).

- `beatStripeRanges(params)` (types `BeatStripeRangeParams`, `BeatStripeRange`): the grid's beat stripes in a pixel range, every other beat counted from each meter segment's first beat, in segments whose beat is 12 px or more and under 512 px. `pixelOf` is the editor's own tick-to-pixel rule (default `Math.round(tick / ticksPerPixel)`), so the stripes fall on that editor's ruler ticks. It was dawcore's, internal.
- `isGridDrawn({ requested, scaleMode, hasTempo })`: whether the grid is drawn: it is asked for (`requested`, the editor's grid option), and the ruler has ticks to follow (`'temporal'` always, `'beats'` with a tempo). Both editors make the rows transparent and tint a selected row only while it holds.
- `DEFAULT_EMPTY_TRACKS_HEIGHT` (200): the height of the tracks area with no track, in both editors. `WHOLE_PIXELS_OR_ZERO_RULE`: whole pixels from 0 to `MAX_PIXELS`, for `numberUnder`.
