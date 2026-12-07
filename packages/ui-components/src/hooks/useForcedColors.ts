import { useSyncExternalStore } from 'react';

const FORCED_COLORS_QUERY = '(forced-colors: active)';

function mediaQuery(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(FORCED_COLORS_QUERY)
    : null;
}

function subscribe(onChange: () => void): () => void {
  const query = mediaQuery();
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}

const getSnapshot = (): boolean => mediaQuery()?.matches ?? false;

const getServerSnapshot = (): boolean => false;

/**
 * Whether the page is shown in forced colours (a high-contrast theme), and
 * followed while it changes. The browser forces the colours of elements, not
 * what a canvas draws: a canvas that should follow the theme draws in a
 * system colour (`CanvasText`) while this is true.
 */
export function useForcedColors(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
