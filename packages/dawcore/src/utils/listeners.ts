/** Reports an error nobody can catch, as the browser reports one thrown by an event listener. */
export function reportThrown(error: unknown): void {
  if (typeof reportError === 'function') reportError(error);
  else console.error(error);
}

/**
 * Calls the listeners as an event does: one that throws is reported and the
 * others still hear, one added on the way hears the next call only, and one
 * ended on the way hears nothing more.
 */
export function callListeners<Args extends unknown[]>(
  listeners: ReadonlySet<(...args: Args) => void>,
  ...args: Args
): void {
  for (const listener of [...listeners]) {
    if (!listeners.has(listener)) continue;
    try {
      listener(...args);
    } catch (error) {
      reportThrown(error);
    }
  }
}
