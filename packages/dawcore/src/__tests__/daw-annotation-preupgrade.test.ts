/**
 * Properties a page sets on <daw-annotation> children before the element is
 * defined: the constructor takes the own properties off and sets them through
 * the accessors, so they are the declaration the children enter with, and no
 * Lit update reads a getter that flushes the track (#983, review of Tasks 6+7).
 *
 * A file of its own: <daw-annotation> must stay undefined until the test
 * defines it, and a definition cannot be undone (skill unit-testing).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import '../elements/daw-annotation-track';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';

type Data = HTMLElement & Record<string, unknown>;

const nextTask = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('<daw-annotation> properties set before its definition', () => {
  it('two children enter with their properties, write no attribute and give no warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(customElements.get('daw-annotation')).toBeUndefined();
    const track = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    document.body.appendChild(track);
    const a = document.createElement('daw-annotation') as unknown as Data;
    a.id = 'a';
    a.start = 5;
    a.end = 6;
    a.startTick = 480;
    a.endTick = 960;
    const c = document.createElement('daw-annotation') as unknown as Data;
    c.id = 'c';
    c.start = 9;
    c.end = '10';
    c.startTick = 1920;
    c.endTick = 2880;
    track.append(a, c);
    await nextTask();
    expect(track.annotations).toEqual([]); // not upgraded: pending
    await import('../elements/daw-annotation');
    await nextTask();
    await nextTask();
    expect(track.annotations).toEqual([
      { id: 'a', start: 5, end: 6, startTick: 480, endTick: 960, lines: [''] },
      { id: 'c', start: 9, end: 10, startTick: 1920, endTick: 2880, lines: [''] },
    ]);
    for (const el of [a, c]) {
      expect(Object.prototype.hasOwnProperty.call(el, 'start')).toBe(false);
      expect(el.getAttributeNames()).toEqual(['id']);
    }
    expect(warn).not.toHaveBeenCalled();
  });
});
