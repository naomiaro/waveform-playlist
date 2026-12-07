/**
 * The page's root font size, and one page-wide subscription to its changes
 * (the browser's default or minimum font size, text-only zoom, an operating
 * system text scale) shared by every element that spaces labels by it. No
 * event announces such a change, so a hidden element one `rem` wide is
 * observed with a `ResizeObserver`: its width is the root font size. With no
 * subscriber the element is removed and nothing observes.
 */
type Listener = () => void;

/** Root font size used when the page's cannot be read. */
const DEFAULT_ROOT_FONT_PX = 16;

const listeners = new Set<Listener>();
let probe: HTMLElement | null = null;
let observer: ResizeObserver | null = null;

/** The root font size now, in pixels; 16 when it cannot be read. */
export function getRootFontPx(): number {
  if (typeof document === 'undefined') return DEFAULT_ROOT_FONT_PX;
  const px = parseFloat(getComputedStyle(document.documentElement).fontSize);
  return Number.isFinite(px) && px > 0 ? px : DEFAULT_ROOT_FONT_PX;
}

/** A hidden element, 1rem wide and no height, out of the page's flow. */
function makeProbe(): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  // CSSOM properties, not a style attribute: allowed under a strict CSP.
  el.style.position = 'absolute';
  el.style.top = '0';
  el.style.left = '0';
  el.style.width = '1rem';
  el.style.height = '0';
  el.style.overflow = 'hidden';
  el.style.visibility = 'hidden';
  el.style.pointerEvents = 'none';
  return el;
}

function onResize(): void {
  for (const listener of [...listeners]) listener();
}

function start(): void {
  if (typeof document === 'undefined' || typeof ResizeObserver === 'undefined') return;
  if (probe?.isConnected && observer) return;
  probe ??= makeProbe();
  // Put back when the page removed it (a page that replaces its body).
  if (!probe.isConnected) (document.body ?? document.documentElement).appendChild(probe);
  observer ??= new ResizeObserver(onResize);
  observer.observe(probe);
}

function stop(): void {
  observer?.disconnect();
  observer = null;
  probe?.remove();
  probe = null;
}

/**
 * Call `listener` after a change of the root font size (and once when the
 * observation starts; compare with {@link getRootFontPx}). Returns the
 * unsubscribe; the last one removes the hidden element and the observer.
 */
export function subscribeRootFontSize(listener: Listener): () => void {
  listeners.add(listener);
  start();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) stop();
  };
}
