/**
 * Forced colours (a high-contrast theme the user chose): the browser replaces
 * the colours of elements with a system palette, but not what a canvas
 * draws. Both editors draw their canvases in these system colours while
 * {@link FORCED_COLORS_QUERY} matches, and redraw when it changes. A canvas
 * `fillStyle` or `strokeStyle` given a system colour keyword resolves to the
 * forced palette.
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
 * - `rulerTick`: every tier of the time ruler's ticks and its middle line.
 * - `gridLine`: the beats grid's lines (`<daw-grid>`), major solid and minor
 *   dashed; the beat stripes are not drawn.
 */
export const FORCED_SYSTEM_COLORS = Object.freeze({
  waveform: 'CanvasText',
  pianoRollNote: 'CanvasText',
  rulerTick: 'CanvasText',
  gridLine: 'GrayText',
} as const);
