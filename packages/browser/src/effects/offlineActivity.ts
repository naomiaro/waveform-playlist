/**
 * Whether an offline effects function has an effect to render, asked before
 * the render: an export with none does not render a tail. The functions of
 * the effects hooks connect straight through when their chain is empty, so
 * being given one says nothing.
 */
const activity = new WeakMap<object, () => boolean>();

/** Says when `effects`, a function of the effects hooks, has an effect to render. */
export function setOfflineActivity(effects: object, isActive: () => boolean): void {
  activity.set(effects, isActive);
}

/**
 * Whether `effects` may render an effect. An app's own function can hold
 * anything, so it counts as one that does; none given renders nothing.
 */
export function mayRenderEffects(effects: object | undefined): boolean {
  if (!effects) return false;
  return activity.get(effects)?.() ?? true;
}
