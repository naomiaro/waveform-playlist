import { CLIP_BOUNDARY_HANDLE_WIDTH } from '../clipBoundaryLook';
import type { ClipStep } from './step';

/** From where to where, in pixels of the timeline. */
interface Span {
  readonly start: number;
  readonly end: number;
}

/** An edge of a clip, as wide as its handle. */
const edgeOf = ({ start, end }: Span, edge: 'left' | 'right'): Span =>
  edge === 'left'
    ? { start, end: Math.min(end, start + CLIP_BOUNDARY_HANDLE_WIDTH) }
    : { start: Math.max(start, end - CLIP_BOUNDARY_HANDLE_WIDTH), end };

/** What has to be in view once the clip is drawn at `after`; `null`: it fills the view. */
function shownPart(part: ClipStep['part'], before: Span, after: Span, view: Span): Span | null {
  if (part !== 'move') return edgeOf(after, part);
  if (after.end - after.start <= view.end - view.start) return after;
  const wasSeen = (at: number) => at >= view.start && at <= view.end;
  if (wasSeen(before.start)) return edgeOf(after, 'left');
  if (wasSeen(before.end)) return edgeOf(after, 'right');
  if (after.start > view.start) return edgeOf(after, 'left');
  if (after.end < view.end) return edgeOf(after, 'right');
  return null;
}

/**
 * Keeps a clip in view that is moved or trimmed without a drag: call it before
 * the step is drawn, and what it returns after. The timeline then scrolls, at
 * once and only as far as it takes, to show
 *
 * - the whole clip after a move;
 * - of one wider than the view, the edge that was in view: the one being
 *   placed. While such a clip fills the view nothing scrolls;
 * - the edge that moved after a trim.
 */
export function holdClipInView(
  container: HTMLElement,
  box: HTMLElement,
  part: ClipStep['part']
): () => void {
  const spanOfBox = (): Span => {
    const origin =
      container.getBoundingClientRect().left + container.clientLeft - container.scrollLeft;
    const { left, right } = box.getBoundingClientRect();
    return { start: left - origin, end: right - origin };
  };
  const before = spanOfBox();
  return () => {
    const width = container.clientWidth;
    if (!box.isConnected || width === 0) return;
    const view = { start: container.scrollLeft, end: container.scrollLeft + width };
    const shown = shownPart(part, before, spanOfBox(), view);
    if (!shown) return;
    if (shown.start < view.start) container.scrollLeft = Math.floor(shown.start);
    else if (shown.end > view.end) container.scrollLeft = Math.ceil(shown.end - width);
  };
}
