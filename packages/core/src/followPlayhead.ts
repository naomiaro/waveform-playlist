import { snapToDevicePixel } from './playheadLook';

/**
 * On the one child of a scroll container that holds the whole timeline:
 * `centrePlayhead` may shift it. A container whose first child does not have
 * it is only scrolled, to the nearest position the browser keeps.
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
 * The line is drawn on whole device pixels, so the timeline has to move by
 * whole device pixels too, or the line leaves the middle and comes back at
 * each step. Which scroll positions there are is the browser's: Chromium keeps
 * device pixels, Firefox finer ones still, WebKit only whole CSS pixels, two
 * device pixels or more on a dense screen. So the position is read back, and what it
 * lacks, a pixel at most, is a `translate` of the content. That stays set
 * while it is 0, since an element with one is a stacking context and one
 * without is not. A pinned element that mounts while the view follows is
 * shifted back from the next change of the shift on.
 */
export function centrePlayhead(container: HTMLElement, pixelPosition: number): void {
  // The page's ratio, by which the line is drawn, also for a view in another window.
  const ratio = globalThis.devicePixelRatio || 1;
  const { clientWidth } = container;
  const middle = Math.floor((clientWidth / 2) * ratio) / ratio;
  const target = Math.max(0, snapToDevicePixel(pixelPosition, ratio) - middle);
  container.scrollLeft = target;
  const content = contentOf(container);
  if (!content) return;
  const kept = container.scrollLeft;
  // A thousandth: a browser gives the position back in floats of its own.
  const rest = Math.round((target - kept) * 1000) / 1000;
  // Nothing to add where the timeline ends and holds the scroll back, or where
  // the scroll is still on its way (`scroll-behavior: smooth`).
  const isAtEnd = rest > 0 && kept + clientWidth > container.scrollWidth - 1;
  setShift(content, isAtEnd || Math.abs(rest) > 1 ? 0 : rest);
}

/** Takes back what `centrePlayhead` added to the scroll position. */
export function endCentring(container: HTMLElement): void {
  const content = contentOf(container);
  if (content) setShift(content, undefined);
}
