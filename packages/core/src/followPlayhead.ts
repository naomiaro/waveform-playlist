import { snapToDevicePixel } from './playheadLook';

/**
 * On the one child of a scroll container that holds the whole timeline:
 * `centrePlayhead` may shift it. A container whose first child does not have
 * it is scrolled in whole pixels.
 */
export const SCROLL_CONTENT_ATTRIBUTE = 'data-scroll-content';

/**
 * On an element inside that child which stays in place while the timeline
 * scrolls (`position: sticky`): it is shifted back by as much.
 */
export const SCROLL_PINNED_ATTRIBUTE = 'data-scroll-pinned';

function contentOf(container: HTMLElement): HTMLElement | null {
  const content = container.firstElementChild;
  return content?.hasAttribute(SCROLL_CONTENT_ATTRIBUTE) ? (content as HTMLElement) : null;
}

/** By how much each content is shifted. Not read from its style, which a browser rewrites. */
const shifts = new WeakMap<HTMLElement, number>();

function setShift(content: HTMLElement, rest: number | undefined): void {
  if (shifts.get(content) === rest) return;
  if (rest === undefined) shifts.delete(content);
  else shifts.set(content, rest);
  content.style.translate = rest === undefined ? '' : `${0 - rest}px`;
  const pinned = content.querySelectorAll<HTMLElement>(`[${SCROLL_PINNED_ATTRIBUTE}]`);
  const back = rest === undefined ? '' : `${rest}px`;
  for (let i = 0; i < pinned.length; i++) pinned[i].style.translate = back;
}

/**
 * Scrolls so that the playhead, at `pixelPosition` of the timeline, stands
 * still in the middle of the container: call it in every frame that follows
 * playback, and `endCentring` when nothing follows it any more.
 *
 * Browsers keep a scroll position in whole CSS pixels, two device pixels or
 * more on a dense screen, and the line is drawn on whole device pixels. Zoomed
 * far out a song moves a few pixels a second: scrolled in whole pixels, the
 * line moves away from the middle and back at each of them, and the timeline
 * visibly jumps. So the rest, less than a pixel, is a `translate` of the
 * content. It stays set while it is 0, since an element with one is a stacking
 * context and one without is not.
 */
export function centrePlayhead(container: HTMLElement, pixelPosition: number): void {
  const ratio = container.ownerDocument.defaultView?.devicePixelRatio ?? 1;
  const content = contentOf(container);
  // Where the line is drawn, so that both move in the same frame.
  const line = snapToDevicePixel(pixelPosition, content ? ratio : 1);
  const target = Math.max(0, line - Math.floor(container.clientWidth / 2));
  const whole = Math.floor(target);
  container.scrollLeft = whole;
  if (!content) return;
  // The end of the timeline holds the scroll back: nothing to add there.
  setShift(content, container.scrollLeft < whole ? 0 : target - whole);
}

/** Takes back what `centrePlayhead` added to the scroll position. */
export function endCentring(container: HTMLElement): void {
  const content = contentOf(container);
  if (content) setShift(content, undefined);
}
