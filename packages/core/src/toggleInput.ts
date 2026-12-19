/**
 * Whether an event's target is a checkbox or a radio button. Their click is
 * also the change of their value, so a render between the click's capturing
 * and bubbling listeners can write the old value back into a controlled one
 * (React does) before its `onChange` runs. Both editors select a track after
 * such a click (#1116).
 */
export function isToggleInput(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) return false;
  const { localName, type } = target as { localName?: unknown; type?: unknown };
  return localName === 'input' && (type === 'checkbox' || type === 'radio');
}
