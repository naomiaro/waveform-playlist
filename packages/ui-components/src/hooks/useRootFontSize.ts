import { useSyncExternalStore } from 'react';

/**
 * The page's root font size, followed. No event announces a change of it (the
 * browser's default or minimum font size, text-only zoom, an operating system
 * text scale), so one hidden element one `rem` wide, shared by every
 * subscriber on the page, is observed with a `ResizeObserver`: its width is
 * the root font size. With no subscriber the element is removed and nothing
 * observes.
 */

/** Root font size used when the page's cannot be read, and in a server render. */
const DEFAULT_ROOT_FONT_PX = 16;

const listeners = new Set<() => void>();
let probe: HTMLElement | null = null;
let observer: ResizeObserver | null = null;

function readRootFontPx(): number {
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

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  start();
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) stop();
  };
}

const getServerSnapshot = (): number => DEFAULT_ROOT_FONT_PX;

/**
 * The root font size in pixels, and a re-render when it changes. A server
 * render, and the render that hydrates it, use 16 px; the page's own size
 * follows right after hydration.
 */
export function useRootFontSize(): number {
  return useSyncExternalStore(subscribe, readRootFontPx, getServerSnapshot);
}
