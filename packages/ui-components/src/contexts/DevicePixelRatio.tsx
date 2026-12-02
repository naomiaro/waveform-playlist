import React, { useState, useEffect, createContext, use, ReactNode } from 'react';

// Guarded so that importing this module on a server does not throw.
function getScale(): number {
  return typeof window === 'undefined' ? 1 : window.devicePixelRatio;
}

// `null` means "no provider": the hook then reads the live value itself, so
// the default is never captured at module-evaluation time.
const DevicePixelRatioContext = createContext<number | null>(null);

type Props = {
  children: ReactNode;
};

export const DevicePixelRatioProvider = ({ children }: Props) => {
  const [scale, setScale] = useState(getScale);

  // A `(resolution: Ndppx)` query only reports a change away from N, so the
  // subscription is rebuilt for each new ratio. Subscribing in an effect (not
  // in the render body) gives one listener at a time, removed on cleanup.
  useEffect(() => {
    const current = getScale();
    if (current !== scale) {
      // The ratio changed between render and this effect.
      setScale(current);
      return;
    }
    if (typeof matchMedia !== 'function') return;

    const query = matchMedia(`(resolution: ${scale}dppx)`);
    const handleChange = () => setScale(getScale());
    query.addEventListener('change', handleChange);
    return () => query.removeEventListener('change', handleChange);
  }, [scale]);

  return <DevicePixelRatioContext value={scale}>{children}</DevicePixelRatioContext>;
};

/**
 * The ratio the canvases are drawn at: `window.devicePixelRatio` as it is,
 * fractions included (1.25 at a 125 % display scale or browser zoom). Under a
 * `DevicePixelRatioProvider` (`WebAudioProvider` and `MediaElementProvider`
 * of `@waveform-playlist/browser` each mount one, so the view and
 * `SpectrogramProvider` read the same value) a change of the ratio re-renders
 * the readers. Without a provider
 * it is the ratio when the reader renders, with no subscription to changes.
 * A canvas's size in device pixels is the CSS size times this ratio, rounded
 * to a whole number.
 */
export const useDevicePixelRatio = (): number => use(DevicePixelRatioContext) ?? getScale();
