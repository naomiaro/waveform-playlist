/**
 * The scroll area of each editor's timeline (React's `WaveformFrame`,
 * `<daw-editor>`'s `.scroll-area`), the same in both (#1122): a region named
 * by the page, else `Timeline`, and a Tab stop while it has something to
 * scroll, so a keyboard user can scroll it in every engine (WCAG 2.1.1).
 * Chromium makes a scroller with nothing focusable in it a Tab stop by
 * itself and Firefox every scroller that overflows; WebKit makes none.
 */
import { readableText } from './trackControlText';

/** The spoken name of the timeline's scroll area when the page names none. */
export const DEFAULT_TIMELINE_LABEL = 'Timeline';

/**
 * The name of the timeline's scroll area: the page's text, trimmed; else
 * {@link DEFAULT_TIMELINE_LABEL}. Empty, only whitespace or (from plain
 * JavaScript) not a string is no text.
 */
export function timelineLabel(given: unknown): string {
  return (typeof given === 'string' ? readableText(given) : undefined) ?? DEFAULT_TIMELINE_LABEL;
}

/** The sizes of a scroll area, as an element reports them. */
export interface ScrollAreaBox {
  readonly scrollWidth: number;
  readonly clientWidth: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
}

/**
 * The `tabindex` of the timeline's scroll area: `0` (a Tab stop) while its
 * content is wider or taller than the area, as Firefox does for any
 * scroller; else `-1`, out of the Tab order and still focusable, so an area
 * that stops overflowing while it has focus (a zoom out) keeps it.
 */
export function timelineTabIndex(area: ScrollAreaBox): 0 | -1 {
  return area.scrollWidth > area.clientWidth || area.scrollHeight > area.clientHeight ? 0 : -1;
}
