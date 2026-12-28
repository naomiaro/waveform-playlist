/**
 * A control nested in a `<daw-track>` that is defined after the control has
 * upgraded: no conclusion, no warning; it links once `<daw-track>` is defined.
 * In a file of its own: a definition cannot be undone, and in any other file
 * `<daw-track>` is defined before this could run (#484).
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { makeFakeAdapter, tick } from './helpers/editor-harness';
import { unavailable } from './helpers/unavailable';

beforeAll(async () => {
  await import('../elements/daw-mute-button');
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

describe('nested in a <daw-track> defined after it', () => {
  it('nested in a <daw-track> defined after it: links once daw-track is defined', async () => {
    vi.stubGlobal('devicePixelRatio', 1);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(customElements.get('daw-track')).toBeUndefined();
    expect(customElements.get('daw-editor')).toBeUndefined();
    document.body.innerHTML =
      '<daw-editor><daw-track id="nested" name="Nested" kind="midi">' +
      '<daw-mute-button></daw-mute-button></daw-track></daw-editor>';
    const el = document.querySelector('daw-mute-button') as Any;
    const editor = document.querySelector('daw-editor') as Any;
    await el.updateComplete;
    const inner = (e: Any): HTMLButtonElement => e.shadowRoot.querySelector('button');
    expect(unavailable(inner(el))).toBe(true);

    await import('../elements/daw-editor');
    await import('../elements/daw-track');
    await import('../elements/daw-audio-clip');
    await import('../elements/daw-midi-clip');
    editor.adapter = makeFakeAdapter().adapter;
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(1));
    await tick(2);
    await el.updateComplete;
    expect(unavailable(inner(el))).toBe(false);
    inner(el).click();
    expect(editor.tracks[0].muted).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });
});
