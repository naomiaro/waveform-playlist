import type { KeyBinding } from './keyboard';

/**
 * The bindings of a set of actions, read-only: the default sets are frozen,
 * because every editor on a page reads the same objects.
 */
export type ShortcutBindings<Action extends string> = Readonly<
  Record<Action, readonly Readonly<KeyBinding>[]>
>;

/** Freeze a set of default bindings, its lists and each binding. Not exported from the package. */
export function frozenBindings<Action extends string>(
  bindings: Record<Action, KeyBinding[]>
): ShortcutBindings<Action> {
  for (const name of Object.keys(bindings) as Action[]) {
    bindings[name].forEach((binding) => Object.freeze(binding));
    Object.freeze(bindings[name]);
  }
  return Object.freeze(bindings);
}
