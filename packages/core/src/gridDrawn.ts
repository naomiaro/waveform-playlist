/**
 * Whether the timeline grid has anything to draw, in both editors. In
 * `'temporal'` mode the grid follows the time ruler's ticks, which need no
 * tempo; in `'beats'` mode it follows the beats, which exist only with a
 * tempo. Called only when the grid option is on.
 */
export function isGridDrawn(state: {
  scaleMode: 'temporal' | 'beats';
  hasTempo: boolean;
}): boolean {
  return state.scaleMode === 'temporal' ? true : state.hasTempo;
}
