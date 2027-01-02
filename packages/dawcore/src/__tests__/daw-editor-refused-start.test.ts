// A play the browser refuses (#783), with the real native adapter and core's question.
import { afterEach, expect, it, vi } from 'vitest';
import '../elements/daw-editor';
import type { DawEditorElement } from '../elements/daw-editor';
import type { DawErrorDetail } from '../events';
import { native } from './helpers/native-adapter';

const EVENTS = ['daw-starting', 'daw-play', 'daw-pause', 'daw-stop', 'daw-error'];

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

/** An editor whose audio context has not run, in a page that says `policy` of it. */
async function setup() {
  const page = { policy: 'disallowed' };
  // happy-dom's own `navigator`, with Firefox's answer.
  vi.stubGlobal(
    'navigator',
    Object.assign(Object.create(navigator), { getAutoplayPolicy: () => page.policy })
  );
  const adapter = native();
  const context = adapter.audioContext as unknown as {
    state: string;
    currentTime: number;
    resume: ReturnType<typeof vi.fn>;
  };
  Object.assign(context, { state: 'suspended', currentTime: 0 });
  context.resume.mockImplementation(async () => {
    // As the browser: a refused `resume()` never settles.
    if (page.policy === 'disallowed') await new Promise(() => {});
    Object.assign(context, { state: 'running', currentTime: 1 });
  });
  const editor = document.createElement('daw-editor') as DawEditorElement;
  editor.adapter = adapter;
  document.body.append(editor);
  await editor.ready();
  const told: string[] = [];
  for (const name of EVENTS) {
    editor.addEventListener(name, (event) => {
      const { operation, error } = (event as CustomEvent<DawErrorDetail | null>).detail ?? {};
      told.push(operation ? `${name} ${operation} ${(error as Error).name}` : name);
    });
  }
  return { editor, page, told };
}

it('reports it at once and rests; the next play asks again and plays', async () => {
  const { editor, page, told } = await setup();
  await editor.play(3);
  expect(told).toEqual(['daw-starting', 'daw-stop', 'daw-error play NotAllowedError']);
  expect([editor.isStarting, editor.isPlaying, editor.currentTime]).toEqual([false, false, 3]);

  told.length = 0;
  page.policy = 'allowed';
  await editor.play();
  expect(told).toEqual(['daw-starting', 'daw-play']);
  expect(editor.isPlaying).toBe(true);
});
