import { FORCED_COLORS_QUERY } from '@waveform-playlist/core';

/**
 * Installs a `matchMedia` whose `(forced-colors: active)` is `active`, and
 * returns a switch that changes it and tells the listeners, as the browser
 * does when a high-contrast theme is turned on or off. Other queries (the
 * device pixel ratio's) never match and keep no listener. Restore the page's
 * own `matchMedia` after each test with {@link restoreMatchMedia}.
 */
export function forcedColors(active: boolean): (next: boolean) => void {
  let matches = active;
  const listeners = new Set<() => void>();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      get matches() {
        return query === FORCED_COLORS_QUERY && matches;
      },
      addEventListener: (_type: string, listener: () => void) => {
        if (query === FORCED_COLORS_QUERY) listeners.add(listener);
      },
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    }),
  });
  return (next) => {
    matches = next;
    [...listeners].forEach((listener) => listener());
  };
}

const original = Object.getOwnPropertyDescriptor(window, 'matchMedia');

/** Puts back the `matchMedia` the page had before {@link forcedColors}. */
export function restoreMatchMedia(): void {
  if (original) Object.defineProperty(window, 'matchMedia', original);
  else delete (window as { matchMedia?: unknown }).matchMedia;
}
