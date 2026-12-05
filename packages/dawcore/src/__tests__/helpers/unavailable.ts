/**
 * An unavailable control (#726): `aria-disabled="true"` and never native
 * `disabled`, so it keeps focus. `false` for a control that is available
 * (no `aria-disabled="true"`, not `disabled`).
 */
export function unavailable(el: Element | null | undefined): boolean {
  if (!el) throw new Error('unavailable(): no element');
  const off = el.getAttribute('aria-disabled') === 'true';
  const native = (el as HTMLButtonElement).disabled === true;
  if (native) throw new Error('unavailable(): the control is natively disabled (#726)');
  return off;
}
