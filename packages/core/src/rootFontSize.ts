/**
 * The page's root font size, and one page-wide observation of its changes
 * (the browser's default or minimum font size, text-only zoom, an operating
 * system text scale), shared by both editors' rulers: their labels are spaced
 * by it. No event announces such a change, so a hidden element one `rem` wide
 * is observed with a `ResizeObserver`: its width is the root font size.
 */

import { isPositiveFinite } from './positiveFinite';

/** Root font size used when the page's cannot be read, and without a `document`. */
const DEFAULT_ROOT_FONT_PX = 16;

type Callback = (rootFontPx: number) => void;

const callbacks = new Set<Callback>();
let probe: HTMLElement | null = null;
let observer: ResizeObserver | null = null;

/** The root font size now, in pixels: 16 without a `document`, or when it is not a size. */
export function rootFontSizePx(): number {
  if (typeof document === 'undefined') return DEFAULT_ROOT_FONT_PX;
  const px = parseFloat(getComputedStyle(document.documentElement).fontSize);
  return isPositiveFinite(px) ? px : DEFAULT_ROOT_FONT_PX;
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
  const px = rootFontSizePx();
  for (const callback of [...callbacks]) callback(px);
}

/** Observes the probe, putting it back first when the page removed it. */
function start(): void {
  if (probe?.isConnected && observer) return;
  probe ??= makeProbe();
  // A page that replaced its body took the probe with it.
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
 * Calls `callback` with the root font size in pixels after it may have
 * changed: once when the observation starts, then on each change (compare
 * with the size you last used). One hidden element, appended to
 * `document.body` and observed by one `ResizeObserver`, serves every
 * callback on the page; each new callback puts it back if the page removed
 * it, and the last unsubscribe removes it. Without a `document` or a
 * `ResizeObserver` (a server render, an old environment) nothing is observed
 * and the unsubscribe does nothing.
 */
export function observeRootFontSize(callback: Callback): () => void {
  if (typeof document === 'undefined' || typeof ResizeObserver === 'undefined') {
    return () => {};
  }
  callbacks.add(callback);
  start();
  return () => {
    callbacks.delete(callback);
    if (callbacks.size === 0) stop();
  };
}
