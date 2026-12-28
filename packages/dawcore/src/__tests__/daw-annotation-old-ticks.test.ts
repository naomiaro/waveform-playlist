// A page written for ticks: the annotation is placed by its seconds, and one
// warning names the new field. Once per page, so in a file of its own.
import { expect, it, vi } from 'vitest';
import '../elements/daw-annotation';
import '../elements/daw-annotation-track';

it('start-tick, and startTick set from code, are not read: one warning, placed by the seconds', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  document.body.innerHTML =
    '<daw-annotation-track>' +
    '<daw-annotation id="a" start="1" end="2" start-tick="3840" end-tick="5760"></daw-annotation>' +
    '</daw-annotation-track>';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const track = document.querySelector('daw-annotation-track') as any;
  const added = document.createElement('daw-annotation');
  added.id = 'b';
  added.setAttribute('start', '3');
  added.setAttribute('end', '4');
  Object.assign(added, { startTick: 9600, endTick: 11520 });
  track.append(added);
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(track.annotations).toEqual([
    { id: 'a', start: 1, end: 2, lines: [''] },
    { id: 'b', start: 3, end: 4, lines: [''] },
  ]);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls[0][0]).toMatch(/startTick of an annotation is not read.*Give startBeat/);
});
