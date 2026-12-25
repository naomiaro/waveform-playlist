/**
 * Forced colours (a high-contrast theme the user chose): the browser replaces
 * the colours of elements with a system palette, but not what a canvas
 * draws. Both editors draw their canvases in these system colours while
 * {@link FORCED_COLORS_QUERY} matches, and redraw when it changes. A canvas
 * `fillStyle` or `strokeStyle` given a system colour keyword resolves to the
 * forced palette. The playhead, the selection and the loop region are
 * elements, whose backgrounds the browser forces to the page colour: they opt
 * out of that (`forced-color-adjust: none`) and use these system colours
 * instead. Both editors' fades are SVG, whose `fill` Chromium does not
 * force: a stylesheet rule gives them their colour.
 */

/** The media query that matches while the page is shown in forced colours. */
export const FORCED_COLORS_QUERY = '(forced-colors: active)';

/**
 * The system colour each drawn part takes in forced colours, in both editors.
 *
 * - `waveform`: the waveform bars, solid, the rest of the canvas transparent
 *   (the forced page colour shows around them). A selected track's bars too,
 *   and the played part is not shaded.
 * - `pianoRollNote`: the notes of a MIDI clip, solid (velocity is not shown).
 * - `rulerTick`: every tier of the ruler's ticks, time or beats.
 * - `gridLine`: the grid's lines, both modes, major solid and minor
 *   dashed; the beat stripes are not drawn.
 * - `fade`: a clip's fade drawings (React's `FadeOverlay`, `<daw-editor
 *   fades>`), a see-through fill of this colour over the faded part and a
 *   solid 1 px line along the fade curve.
 * - `playhead`: the playhead line (and the marker of React's
 *   `PlayheadWithMarker`), an element whose background the browser would
 *   force to the page colour.
 * - `selection`: the time selection, an element too: a see-through fill of
 *   this colour over the waveform, and solid edges at its start and end.
 * - `loopRegion`: React's loop region in the timescale, the same see-through
 *   fill, its marker triangles solid and its edges dashed: the shape, not
 *   the colour, tells it from the selection.
 * - `sliderTrack`, `sliderThumb`: a range input's track and thumb (the
 *   track controls' volume and pan, React's master volume), drawn with
 *   backgrounds the browser would force to the page colour. The input opts
 *   out (`forced-color-adjust: none`): the track takes `sliderTrack`, the
 *   thumb `sliderThumb` with a 2 px ring of `Canvas`, which keeps the thumb
 *   apart from the track where the two colours are close (in a dark palette
 *   `CanvasText` against `GrayText` is under 3:1).
 * - `focusRing`: the outline of a focused element that opts out of forced
 *   colours or draws its own ring: React's annotation list rows (#723),
 *   `<daw-annotation-list>`'s cells, the range inputs and select (React's
 *   `BaseSlider` and `BaseSelect`, dawcore's volume and pan sliders), and a
 *   pressed toggle button with a keyboard focus, drawn 1 px outside its
 *   `pressedFill`. The sliders, the select and the pressed toggle opt out
 *   (`forced-color-adjust: none`), which keeps the browser's own ring in its
 *   normal colour; the list rows draw their own ring.
 * - `pressedFill`, `pressedText`: a pressed toggle button (the track
 *   controls' Mute and Solo, dawcore's Record during a take), whose fill the browser
 *   would force to the button colour of an unpressed one. The button opts
 *   out (`forced-color-adjust: none`): its fill and border take
 *   `pressedFill`, its word `pressedText` (#493).
 * - `clipBoundary`: a clip's trim handle under the pointer or while it is
 *   dragged, an element whose colours the browser would force: it opts out
 *   (`forced-color-adjust: none`) and draws its line in this colour, at
 *   `CLIP_BOUNDARY_LINE_WIDTH`, or `CLIP_BOUNDARY_DRAG_LINE_WIDTH` while
 *   dragged.
 * - `selectedTrack`: the mark of the selected track, a bar at the start of its
 *   controls and a line above and below the whole track, the only sign of the
 *   selection in forced colours, which drop the tinted backgrounds. It opts
 *   out (`forced-color-adjust: none`); the bar is
 *   `FORCED_SELECTED_TRACK_BAR_WIDTH` wide.
 */
export const FORCED_SYSTEM_COLORS = Object.freeze({
  waveform: 'CanvasText',
  pianoRollNote: 'CanvasText',
  rulerTick: 'CanvasText',
  gridLine: 'GrayText',
  fade: 'GrayText',
  playhead: 'Highlight',
  selection: 'Highlight',
  loopRegion: 'Highlight',
  sliderTrack: 'GrayText',
  sliderThumb: 'CanvasText',
  focusRing: 'Highlight',
  pressedFill: 'Highlight',
  pressedText: 'HighlightText',
  clipBoundary: 'Highlight',
  selectedTrack: 'Highlight',
} as const);

/**
 * The opacity of a fade's see-through fill of `FORCED_SYSTEM_COLORS.fade` in
 * forced colours (`fill-opacity`), in both editors: the faded part shows as a
 * tint of the system colour, and the solid line along the curve carries the
 * contrast.
 */
export const FORCED_FADE_FILL_OPACITY = 0.3;
