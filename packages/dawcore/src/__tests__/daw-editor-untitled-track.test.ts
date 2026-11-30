// #484: a track declared or added without a name stores '' (not 'Untitled');
// what is drawn for it is the `untitledTrack` word, and the developer
// messages keep the English word.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { appendTrackElement, makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-clip');
  await import('../elements/daw-piano-roll');
});

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('fetch should not be called')));
});

afterEach(() => {
  document.body.querySelectorAll('daw-editor').forEach((el) => el.remove());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/* eslint-disable @typescript-eslint/no-explicit-any */
const NOTES = [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }];

async function nameless(): Promise<{ editor: any; id: string }> {
  const editor = (await mountEditor()) as any;
  const el = await appendTrackElement(editor, { midi: { notes: NOTES } });
  return { editor, id: el.trackId };
}

const stripOf = (editor: any): any => editor.shadowRoot.querySelector('daw-track-controls');

describe('a nameless track stores an empty name', () => {
  it('a <daw-track> with no name reads "" before and after it enters', async () => {
    const editor = (await mountEditor({ adapter: null })) as any;
    const el = document.createElement('daw-track') as any;
    el.setAttribute('kind', 'midi');
    expect(el.name).toBe('');
    editor.appendChild(el);
    editor.adapter = makeFakeAdapter().adapter;
    await tick(3);
    expect(el.name).toBe('');
    expect(editor.tracks[0].name).toBe('');
  });

  it('addTrack without a name stores ""', async () => {
    const editor = (await mountEditor()) as any;
    await editor.addTrack({ midi: { notes: NOTES } });
    expect(editor.tracks[0].name).toBe('');
  });

  it('updateTrack(id, { name: "" }) stores ""', async () => {
    const { editor, id } = await nameless();
    editor.updateTrack(id, { name: 'A' });
    editor.updateTrack(id, { name: '' });
    expect(editor._arrangement.getTracks()[0].name).toBe('');
  });
});

describe('a name that is not a string is stored as ""', () => {
  it('updateTrack(id, { name: 0 }) on an entered track', async () => {
    const { editor, id } = await nameless();
    editor.updateTrack(id, { name: 'A' });
    editor.updateTrack(id, { name: 0 as never });
    expect(editor.tracks[0].name).toBe('');
    editor.updateTrack(id, { name: false as never });
    expect(editor.tracks[0].name).toBe('');
  });

  it('trackEl.name = 0 on a live track (_requestTrackChange)', async () => {
    const editor = (await mountEditor()) as any;
    const el = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    (el as any).name = 0;
    expect(editor.tracks[0].name).toBe('');
    expect((el as any).name).toBe('');
  });

  it('addTrack({ name: 0 })', async () => {
    const editor = (await mountEditor()) as any;
    await editor.addTrack({ name: 0 as never, midi: { notes: NOTES } });
    expect(editor.tracks[0].name).toBe('');
  });

  it('updateTrack(id, { name: 0 }) on a track added and waiting to enter', async () => {
    const editor = (await mountEditor({ adapter: null })) as any;
    const added: Promise<string> = editor.addTrack({ name: 'Late', midi: { notes: NOTES } });
    added.catch(() => {});
    await tick(2);
    const id: string = editor.tracks[0].trackId;
    editor.updateTrack(id, { name: 0 as never });
    expect(editor._pending.get(id).descriptor.name).toBe('');
    editor.adapter = makeFakeAdapter().adapter;
    await added;
    expect(editor._arrangement.getTracks()[0].name).toBe('');
  });
});

describe('what is drawn for a nameless track', () => {
  it('the strip draws Untitled, and the app word', async () => {
    const { editor } = await nameless();
    await editor.updateComplete;
    const strip = stripOf(editor);
    await strip.updateComplete;
    const nameEl = strip.shadowRoot.querySelector('daw-track-name');
    await nameEl.updateComplete;
    const drawn = () => nameEl.shadowRoot.querySelector('[part="name"]').textContent;
    expect(drawn()).toBe('Untitled');
    editor.trackControlStrings = { untitledTrack: 'Sans titre' };
    await editor.updateComplete;
    await nameEl.updateComplete;
    expect(drawn()).toBe('Sans titre');
  });

  it('a clip with no name has the header text Untitled', async () => {
    const editor = (await mountEditor()) as any;
    editor.setAttribute('clip-headers', '');
    await editor.addTrack({ midi: { notes: NOTES } });
    await tick(2);
    await editor.updateComplete;
    const header = editor.shadowRoot.querySelector('.clip-header span');
    expect(header?.textContent).toBe('Untitled');
  });

  it('a clip error keeps the English word for the track', async () => {
    const editor = (await mountEditor()) as any;
    const id = await editor.addTrack({ midi: { notes: NOTES } });
    await expect(editor.addClip(id, { src: '/audio/take.mp3' })).rejects.toThrow(
      /audio clip on MIDI track "Untitled"/
    );
  });
});
