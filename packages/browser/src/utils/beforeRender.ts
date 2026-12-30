/**
 * Work that has to end before an offline context renders, by its raw context.
 * It is awaited after the build, when the live context is Tone's global one
 * again: anything live that runs while a build waits lands on the offline
 * context (#943).
 */
const pending = new WeakMap<object, readonly Promise<unknown>[]>();

/** Has the render of `rawContext` wait for `work`; its rejection fails the render. */
export function awaitBeforeRender(rawContext: object, work: Promise<unknown>): void {
  // A build that fails never awaits it: not an unhandled rejection then.
  work.catch(() => {});
  pending.set(rawContext, [...(pending.get(rawContext) ?? []), work]);
}

/** Resolves when the work given for `rawContext` has ended. */
export async function readyToRender(rawContext: object): Promise<void> {
  await Promise.all(pending.get(rawContext) ?? []);
}
