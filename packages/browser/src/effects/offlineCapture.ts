/**
 * The offline effects functions of the effects hooks, as their chains are at
 * one moment. An export takes them when it starts: whether a tail is rendered
 * is decided there, and the render, which may wait behind another export,
 * renders the same effects. An app's own function is called when the render
 * builds, whatever it holds then.
 */
const captures = new WeakMap<object, () => object | undefined>();

/**
 * Says how `effects`, a function of the effects hooks, is taken: `capture`
 * returns a function that renders the chain of that moment, or `undefined`
 * when the chain has no effect to render.
 */
export function setOfflineCapture<F extends object>(
  effects: F,
  capture: () => F | undefined
): void {
  captures.set(effects, capture);
}

/**
 * `effects` as it is now, `undefined` when it has nothing to render. An app's
 * own function can hold anything, so it counts as one that renders an effect.
 */
export function captureOfflineEffects<F extends object>(effects: F | undefined): F | undefined {
  if (!effects) return undefined;
  const capture = captures.get(effects);
  // `setOfflineCapture` ties the captured function's type to that of `effects`.
  return capture ? (capture() as F | undefined) : effects;
}
