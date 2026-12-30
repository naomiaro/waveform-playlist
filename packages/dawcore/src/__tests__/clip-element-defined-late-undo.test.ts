/**
 * A <daw-midi-clip> not defined yet when its <daw-track> entered arrives from its
 * own event once defined (#981), with no undo step, like a clip the page
 * appends (#994: what the page adds is not an undo step; until #994 it was
 * one step, see the test's Rule comment).
 *
 * A MIDI track: happy-dom calls no attributeChangedCallback at an upgrade
 * (notes/testing.md), so the late clip's properties get no values from its
 * attributes, and an empty MIDI clip is valid there (on an audio track it
 * would be refused for having no source). The Chromium run with sources is
 * e2e/dawcore-editor-defined-late.spec.ts (`?clip-late`).
 *
 * A file of its own: <daw-midi-clip> is defined partway through (skill
 * unit-testing).
 */
import { it, expect, vi, afterAll } from 'vitest';
import '../elements/daw-track';
import '../elements/daw-editor';
import type { DawEditorElement } from '../elements/daw-editor';
import { makeFakeAdapter } from './helpers/editor-harness';

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 20));

afterAll(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

it('a clip defined after its track entered is no undo step, like an appended clip', async () => {
  vi.stubGlobal('devicePixelRatio', 1);
  expect(customElements.get('daw-midi-clip')).toBeUndefined();
  document.body.innerHTML =
    '<daw-editor><daw-track name="Keys" kind="midi"><daw-midi-clip></daw-midi-clip></daw-track></daw-editor>';
  const editor = document.querySelector('daw-editor') as DawEditorElement;
  editor.adapter = makeFakeAdapter().adapter as unknown as DawEditorElement['adapter'];
  await nextTask();
  expect(editor.arrangement.getTracks()[0].clips).toHaveLength(0);
  expect(editor.arrangement.canUndo).toBe(false);

  await import('../elements/daw-midi-clip');
  await nextTask();
  expect(editor.arrangement.getTracks()[0].clips).toHaveLength(1);
  // Rule (#994): the late clip was one undo step (canUndo true, and an Undo
  // took the clip out); now no step, and no Undo takes it out.
  expect(editor.arrangement.canUndo).toBe(false);
  editor.undo();
  expect(editor.arrangement.getTracks()[0].clips).toHaveLength(1);
});
