/**
 * An unavailable control (#726): `aria-disabled="true"` and never native
 * `disabled`, so it keeps focus. `false` for a control that is available
 * (no `aria-disabled="true"`, not `disabled`).
 *
 * Where the test file stubs `attachInternals` (`installCustomStates()`), the
 * host's `:state(unavailable)` must agree with the inner control: a page
 * styles the control through it, since CSS takes no attribute selector after
 * `::part()`.
 */
export function unavailable(el: Element | null | undefined): boolean {
  if (!el) throw new Error('unavailable(): no element');
  const off = el.getAttribute('aria-disabled') === 'true';
  const native = (el as HTMLButtonElement).disabled === true;
  if (native) throw new Error('unavailable(): the control is natively disabled (#726)');
  const host = (el.getRootNode() as ShadowRoot).host;
  const states = host ? customStates.get(host) : undefined;
  if (states && states.has('unavailable') !== off) {
    throw new Error(
      `unavailable(): aria-disabled is ${off} but :state(unavailable) on <${host.localName}> is ${!off}`
    );
  }
  return off;
}

const customStates = new WeakMap<Element, Set<string>>();

/**
 * Stub `attachInternals` (happy-dom has none) with a set of states per
 * element, before the elements are created. Returns the restore function
 * and a reader of an element's states.
 */
export function installCustomStates(): {
  restore: () => void;
  hasState: (el: Element, name: string) => boolean;
} {
  const proto = HTMLElement.prototype as unknown as { attachInternals?: () => unknown };
  const original = proto.attachInternals;
  proto.attachInternals = function (this: HTMLElement) {
    const set = new Set<string>();
    customStates.set(this, set);
    return { states: set };
  };
  return {
    restore: () => {
      proto.attachInternals = original;
    },
    hasState: (el, name) => customStates.get(el)?.has(name) ?? false,
  };
}
