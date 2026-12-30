/**
 * A <daw-audio-clip> not defined yet when its <daw-track> enters the arrangement
 * (#981; a page that loads the clip element in a later script). Its track's
 * entry read the plain element as a MIDI clip with no source: a false
 * `daw-clip-error`, and a TypeError in an arrangement subscriber
 * (`clip._setDetached`). The entry now skips it; it enters from its own
 * connected event when it upgrades.
 *
 * Only the entry is tested here: happy-dom does not call
 * attributeChangedCallback at an upgrade (notes/testing.md), so the
 * properties of the clip it upgrades never get its attributes' values. The
 * undo rule of a late clip is clip-element-defined-late-undo.test.ts; the whole
 * path with sources, the clip entering once it is defined, is
 * e2e/dawcore-editor-defined-late.spec.ts.
 *
 * A file of its own: <daw-audio-clip> must stay undefined (skill unit-testing).
 */
import { it, expect, vi, afterAll } from 'vitest';
import '../elements/daw-track';
import '../elements/daw-editor';
import type { DawEditorElement } from '../elements/daw-editor';
import { makeFakeAdapter } from './helpers/editor-harness';

afterAll(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("a track's entry skips a <daw-audio-clip> that is not defined yet", async () => {
  vi.stubGlobal('devicePixelRatio', 1);
  const warnings: string[] = [];
  vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    warnings.push(args.map(String).join(' '));
  });
  expect(customElements.get('daw-audio-clip')).toBeUndefined();
  document.body.innerHTML =
    '<daw-editor><daw-track name="Drums">' +
    '<daw-audio-clip src="/kick.opus" start="1" duration="2"></daw-audio-clip>' +
    '</daw-track></daw-editor>';
  const editor = document.querySelector('daw-editor') as DawEditorElement;
  const clipErrors: unknown[] = [];
  editor.addEventListener('daw-clip-error', (e) => clipErrors.push((e as CustomEvent).detail));
  editor.adapter = makeFakeAdapter().adapter as unknown as DawEditorElement['adapter'];
  await new Promise((resolve) => setTimeout(resolve, 20));

  const entered = editor.arrangement.getTracks();
  expect(entered.map((t) => t.name)).toEqual(['Drums']);
  expect(entered[0].clips).toEqual([]);
  expect(clipErrors).toEqual([]);
  expect(warnings.filter((w) => w.includes('[dawcore]') || w.includes('subscriber'))).toEqual([]);
});
