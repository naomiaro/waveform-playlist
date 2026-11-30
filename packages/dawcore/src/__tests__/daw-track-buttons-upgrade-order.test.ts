/**
 * A mixer panel placed before the editor in the HTML, upgraded before
 * <daw-editor> and <daw-track> are defined: no conclusion, no warning; it
 * links once both are defined. In a file of its own: a definition cannot be
 * undone, and the other files define the editor first.
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { makeFakeAdapter, tick } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../elements/daw-mute-button');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

describe('upgraded before <daw-editor> is defined', () => {
  it('upgraded before <daw-editor> is defined: no conclusion, links after definition', async () => {
    vi.stubGlobal('devicePixelRatio', 1);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const whenDefined = vi.spyOn(customElements, 'whenDefined');
    document.body.innerHTML =
      '<daw-mute-button for="kick"></daw-mute-button>' +
      '<daw-mute-button id="by-id"></daw-mute-button>' +
      '<daw-editor><daw-track id="kick" name="Kick" kind="midi"></daw-track></daw-editor>';
    const byFor = document.querySelector('daw-mute-button') as Any;
    const byId = document.querySelector('#by-id') as Any;
    const editor = document.querySelector('daw-editor') as Any;
    // `editor` set to a <daw-editor> not yet upgraded (the id is not known yet).
    byId.trackId = 'not-yet';
    byId.editor = editor;
    await byFor.updateComplete;
    await byId.updateComplete;
    const inner = (el: Any): HTMLButtonElement => el.shadowRoot.querySelector('button');
    expect(inner(byFor).disabled).toBe(true);
    expect(inner(byId).disabled).toBe(true);
    // Tree mutations while undefined: each element still waits once per name.
    document.body.appendChild(document.createElement('span'));
    document.body.appendChild(document.createElement('span'));
    await byFor.updateComplete;
    // No conclusion: each waits for the definition it lacks, once.
    const waitedFor = whenDefined.mock.calls.map((c) => c[0]);
    expect(waitedFor.filter((n) => n === 'daw-track')).toHaveLength(1);
    expect(waitedFor.filter((n) => n === 'daw-editor')).toHaveLength(1);

    await import('../elements/daw-editor');
    await import('../elements/daw-track');
    await import('../elements/daw-clip');
    editor.adapter = makeFakeAdapter().adapter;
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(1));
    byId.trackId = editor.tracks[0].trackId;
    await tick(2);
    await byFor.updateComplete;
    await byId.updateComplete;
    expect(inner(byFor).disabled).toBe(false);
    // happy-dom 21 runs no attributeChangedCallback for the attributes of an
    // element parsed before its definition (probed: name "" after upgrade),
    // so the track enters with an empty name here, spoken as "Untitled"; a browser reads name="Kick".
    expect(inner(byFor).getAttribute('aria-label')).toBe('Mute, Untitled');
    expect(inner(byId).disabled).toBe(false);
    inner(byFor).click();
    expect(editor.tracks[0].muted).toBe(true);
    expect(warn).not.toHaveBeenCalled();
    document.body.replaceChildren();
  });

  it('nested in a <daw-track> defined after it: links once daw-track is defined', async () => {
    vi.stubGlobal('devicePixelRatio', 1);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    document.body.innerHTML =
      '<daw-editor><daw-track id="nested" name="Nested" kind="midi">' +
      '<daw-mute-button></daw-mute-button></daw-track></daw-editor>';
    const el = document.querySelector('daw-mute-button') as Any;
    const editor = document.querySelector('daw-editor') as Any;
    await el.updateComplete;
    const inner = (e: Any): HTMLButtonElement => e.shadowRoot.querySelector('button');
    expect(inner(el).disabled).toBe(true);
    await import('../elements/daw-editor');
    await import('../elements/daw-track');
    await import('../elements/daw-clip');
    editor.adapter = makeFakeAdapter().adapter;
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(1));
    await tick(2);
    await el.updateComplete;
    expect(inner(el).disabled).toBe(false);
    inner(el).click();
    expect(editor.tracks[0].muted).toBe(true);
    expect(warn).not.toHaveBeenCalled();
    document.body.replaceChildren();
  });
});
