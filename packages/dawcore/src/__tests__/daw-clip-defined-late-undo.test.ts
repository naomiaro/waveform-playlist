/**
 * A <daw-clip> not defined yet when its <daw-track> entered arrives from its
 * own event once defined (#981). It is part of the page's load, so it gets
 * the page tracks' history rule (maintainer's choice, #989): entering an
 * empty history it makes no undo step. A clip a script appends afterwards
 * is one step, as before.
 *
 * A MIDI track: happy-dom calls no attributeChangedCallback at an upgrade
 * (notes/testing.md), so the late clip's properties get no values from its
 * attributes, and an empty MIDI clip
 * is valid there (on an audio track it would be refused for having no
 * source). The Chromium run with sources is
 * e2e/dawcore-editor-defined-late.spec.ts (`?clip-late`).
 *
 * A file of its own: <daw-clip> is defined partway through (skill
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

it('a late clip makes no undo step at load; a clip appended afterwards makes one', async () => {
  vi.stubGlobal('devicePixelRatio', 1);
  expect(customElements.get('daw-clip')).toBeUndefined();
  document.body.innerHTML =
    '<daw-editor><daw-track name="Keys" kind="midi"><daw-clip></daw-clip></daw-track></daw-editor>';
  const editor = document.querySelector('daw-editor') as DawEditorElement;
  editor.adapter = makeFakeAdapter().adapter as unknown as DawEditorElement['adapter'];
  await nextTask();
  expect(editor.arrangement.getTracks()[0].clips).toHaveLength(0);
  expect(editor.canUndo).toBe(false);

  await import('../elements/daw-clip');
  await nextTask();
  expect(editor.arrangement.getTracks()[0].clips).toHaveLength(1);
  expect(editor.canUndo).toBe(false);

  // A clip the page appends after load is an undo step, as before.
  const appended = document.createElement('daw-clip');
  appended.setAttribute('start', '5');
  appended.setAttribute('duration', '1');
  editor.querySelector('daw-track')!.appendChild(appended);
  await nextTask();
  expect(editor.arrangement.getTracks()[0].clips).toHaveLength(2);
  expect(editor.canUndo).toBe(true);
});
