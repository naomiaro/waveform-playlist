---
'@dawcore/components': patch
---

`<daw-editor>` draws its grid only with the new `grid` attribute (property `grid`, default `false`, not reflected), in both scale modes: in time mode a line at every tick of the time ruler, in beats mode a line at every tick of the beats ruler and a stripe on every other beat. Before, an editor with `scale-mode="beats"` always drew a grid, and one in time mode never could. A page that wants the grid in beats mode now adds `grid`.

- While the grid is drawn the track rows are transparent, each clip keeps `--daw-track-background`, and a selected row (and a row being dragged to a new place) is tinted with a new custom property, `--daw-grid-selected-row-background` (default `rgba(99, 199, 95, 0.08)`); `transparent` leaves only the clips' tint. Before, a selected row in beats mode was transparent, and only its clips were tinted. Without the grid the rows keep their own background in both modes.
- The rows follow the scale mode the editor draws, also when `scaleMode` is set from code: they followed the `scale-mode` attribute, so with the property set they stayed transparent in time mode, or opaque over the grid in beats mode.
- `<daw-grid>` draws its lines and stripes as elements in its shadow root, not canvases: each line 1 CSS px wide, each stripe under the lines, for the visible chunks only. The `--daw-grid-*` properties colour them as before; in forced colours the lines are `GrayText`, the major ones solid and the others dashed, and no stripe is shown.
- `<daw-grid>` has `scaleMode` (`'temporal'` by default, as `<daw-ruler>`), `samplesPerPixel` and `sampleRate`, and draws the time ruler's lines in time mode. A `<daw-grid>` a page creates itself draws time mode unless given `scaleMode = 'beats'`.
- The scroll area's default `min-height` (`--daw-min-height`, 200 px) is core's `DEFAULT_EMPTY_TRACKS_HEIGHT`, the default of React's empty tracks area too; the value is unchanged.
- The notes of this release on `<daw-grid>`'s lines in beats mode and in forced colours now name the `grid` attribute and both scale modes.

The peer range on `@waveform-playlist/core` starts at 14.0.0-next.18, the first version with `beatStripeRanges`, `isGridDrawn` and `DEFAULT_EMPTY_TRACKS_HEIGHT`.
