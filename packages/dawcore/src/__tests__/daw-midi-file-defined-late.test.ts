// A file of its own: a definition cannot be undone.
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@dawcore/midi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@dawcore/midi')>()),
  loadMidiTracks: vi.fn(() => new Promise(() => {})),
}));
import { loadMidiTracks } from '@dawcore/midi';
import '../elements/daw-editor';
import { mountEditor, tick } from './helpers/editor-harness';

afterEach(() => {
  document.body.innerHTML = '';
});

it('a <daw-midi-file> that is not defined yet holds nothing back, and loads once it is', async () => {
  expect(customElements.get('daw-midi-file')).toBeUndefined();
  const file = document.createElement('daw-midi-file');
  // Set by the page on what is a plain element so far.
  Object.assign(file, { src: '/a.mid' });
  const editor = await mountEditor({ before: (el) => void el.append(file) });
  await tick(3);
  expect(editor.canPlay).toBe(true);
  expect(loadMidiTracks).not.toHaveBeenCalled();

  await import('../elements/daw-midi-file');
  await tick(6);
  expect(loadMidiTracks).toHaveBeenCalledTimes(1);
});
