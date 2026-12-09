/**
 * Whether the timeline grid is drawn, in both editors: the grid option is on
 * (`requested`), and the ruler has ticks to follow. In `'temporal'` mode the
 * grid follows the time ruler's ticks, which need no tempo; in `'beats'` mode
 * it follows the beats, which exist only with a tempo. A track row is see-through
 * and a selected row takes the grid's tint only while this is true.
 */
export function isGridDrawn(state: {
  requested: boolean;
  scaleMode: 'temporal' | 'beats';
  hasTempo: boolean;
}): boolean {
  return state.requested && (state.scaleMode === 'temporal' || state.hasTempo);
}
