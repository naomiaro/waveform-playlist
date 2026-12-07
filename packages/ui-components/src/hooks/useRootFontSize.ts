import { useSyncExternalStore } from 'react';
import { observeRootFontSize, rootFontSizePx } from '@waveform-playlist/core';

/** The root font size of a server render and of the render that hydrates it. */
const SERVER_ROOT_FONT_PX = 16;

const subscribe = (onChange: () => void): (() => void) => observeRootFontSize(onChange);

const getServerSnapshot = (): number => SERVER_ROOT_FONT_PX;

/**
 * The page's root font size in pixels, and a re-render when it changes (core's
 * `observeRootFontSize`), also when only the text size changes. A server
 * render, and the render that hydrates it, use 16 px; the page's own size
 * follows right after hydration.
 */
export function useRootFontSize(): number {
  return useSyncExternalStore(subscribe, rootFontSizePx, getServerSnapshot);
}
