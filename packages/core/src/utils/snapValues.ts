import type { SnapTo } from './musicalTicks';

/** Every `SnapTo` value, in the order a "Snap" menu lists them. Frozen. */
export const SNAP_TO_VALUES: readonly SnapTo[] = Object.freeze([
  'off',
  'smart',
  'bar',
  'beat',
  '1/2',
  '1/4',
  '1/8',
  '1/16',
  '1/32',
  '1/64',
  '1/128',
  '1/2T',
  '1/4T',
  '1/8T',
  '1/16T',
  '1/32T',
  '1/64T',
  'second',
  'decisecond',
  'centisecond',
  'millisecond',
  'sample',
] as const);

const ALL = new Set<unknown>(SNAP_TO_VALUES);
const TIME = new Set<SnapTo>(['second', 'decisecond', 'centisecond', 'millisecond', 'sample']);

/** True when `value` is one of the `SnapTo` strings. */
export function isSnapTo(value: unknown): value is SnapTo {
  return ALL.has(value);
}

/** True for a value of the time list: `'second'` … `'millisecond'`, `'sample'`. */
export function isTimeSnap(value: SnapTo): boolean {
  return TIME.has(value);
}

/** True for a musical value: `'bar'`, `'beat'` and the note values. */
export function isMusicalSnap(value: SnapTo): boolean {
  return isSnapTo(value) && value !== 'off' && value !== 'smart' && !TIME.has(value);
}

/**
 * True when `value` snaps on the musical grid, in ticks: a musical value in
 * either scale mode, or `'smart'` while the beats ruler is drawn.
 */
export function snapsInTicks(value: SnapTo, scaleMode: 'temporal' | 'beats'): boolean {
  return isMusicalSnap(value) || (value === 'smart' && scaleMode === 'beats');
}
