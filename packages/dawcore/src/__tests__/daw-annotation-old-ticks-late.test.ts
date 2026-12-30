// Ticks a page set before the element was defined. In a file of its own: a
// definition cannot be undone, and the warning comes once per page.
import { expect, it, vi } from 'vitest';

it('startTick set before the definition warns when the element is upgraded', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const early = document.createElement('daw-annotation');
  Object.assign(early, { startTick: 9600, start: 3 });
  document.body.append(early);
  await import('../elements/daw-annotation');

  // Lit warns too, of its development build.
  const ours = warn.mock.calls
    .map(([message]) => String(message))
    .filter((m) => m.includes('Tick'));
  expect(ours).toEqual([expect.stringMatching(/startTick of an annotation is not read/)]);
  expect(Object.prototype.hasOwnProperty.call(early, 'startTick')).toBe(false);
  expect((early as unknown as { start: number }).start).toBe(3);
});
