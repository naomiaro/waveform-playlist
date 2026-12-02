/**
 * `editor.arrangement` set while <daw-editor> was not defined yet (#981): the
 * value is an own property of the plain element. The upgrade must send it
 * through the setter; as a plain accessor it stayed shadowed, so
 * `editor.arrangement` returned the value while the editor played its own
 * arrangement (a reviewer's run on #989).
 *
 * A file of its own: <daw-editor> is defined partway through, and a
 * definition cannot be undone (skill unit-testing).
 */
import { it, expect, vi, afterAll } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';
import '../elements/daw-track';
import type { DawEditorElement } from '../elements/daw-editor';

afterAll(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

it('an arrangement handed in before the definition is the one the editor plays', async () => {
  vi.stubGlobal('devicePixelRatio', 1);
  expect(customElements.get('daw-editor')).toBeUndefined();
  const editor = document.createElement('daw-editor') as DawEditorElement;
  editor.innerHTML = '<daw-track name="Page"></daw-track>';
  document.body.appendChild(editor);
  const handed = createArrangement({
    tracks: [{ ...createTrack({ name: 'Handed', clips: [] }), id: 'handed-1' }],
  });
  (editor as unknown as { arrangement: unknown }).arrangement = handed;

  await import('../elements/daw-editor');
  await editor.updateComplete;

  expect(Object.prototype.hasOwnProperty.call(editor, 'arrangement')).toBe(false);
  expect(editor.arrangement).toBe(handed);
  // The handed-in arrangement is played alone: the page's track waits.
  expect(editor.tracks.map((t) => t.trackId)).toEqual(['handed-1']);
});
