/**
 * The device pixel ratio, and one page-wide subscription to its changes
 * (browser zoom, a window moved to another screen) shared by every canvas
 * element (#998). A `(resolution: Ndppx)` query reports only a change away
 * from N, so the query is made again for each new ratio. With no subscriber
 * nothing listens.
 */
type Listener = () => void;

const listeners = new Set<Listener>();
let query: { removeEventListener(type: 'change', cb: () => void): void } | null = null;

/** The ratio now: `window.devicePixelRatio` as it is, fractions included. */
export function getDevicePixelRatio(): number {
  const ratio = typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1;
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
}

function watch(): void {
  query?.removeEventListener('change', onChange);
  query = null;
  if (listeners.size === 0 || typeof matchMedia !== 'function') return;
  const next = matchMedia(`(resolution: ${getDevicePixelRatio()}dppx)`);
  next.addEventListener('change', onChange);
  query = next;
}

function onChange(): void {
  watch();
  for (const listener of [...listeners]) listener();
}

/** Call `listener` after each change of the ratio. Returns the unsubscribe. */
export function subscribeDevicePixelRatio(listener: Listener): () => void {
  listeners.add(listener);
  if (listeners.size === 1) watch();
  return () => {
    if (!listeners.delete(listener)) return;
    if (listeners.size === 0) watch();
  };
}
