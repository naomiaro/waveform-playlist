/**
 * A <daw-annotation-track> defined after the page has its children: its
 * upgrade gives its observer no record of them, so the track reads its
 * children when it connects (#983, spec "Entry"), and the end-of-task
 * judgement runs with no read in between.
 *
 * A file of its own: <daw-annotation-track> must stay undefined until the
 * test defines it, and a definition cannot be undone (skill unit-testing).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import '../elements/daw-annotation';

const nextTask = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('<daw-annotation-track> defined after its children', () => {
  it('reads its children on connect: a refused twin warns with no read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(customElements.get('daw-annotation-track')).toBeUndefined();
    const track = document.createElement('daw-annotation-track');
    track.innerHTML =
      '<daw-annotation id="a">one</daw-annotation><daw-annotation id="a">two</daw-annotation>';
    document.body.appendChild(track);
    await nextTask();
    await import('../elements/daw-annotation-track');
    expect(customElements.get('daw-annotation-track')).toBeDefined();
    await nextTask();
    await nextTask();
    const refusals = warn.mock.calls.filter((call) => String(call[0]).includes('holds the id'));
    expect(refusals).toHaveLength(1);
  });
});
