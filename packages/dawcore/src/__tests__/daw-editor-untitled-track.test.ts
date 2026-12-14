// #484: a track declared or added without a name stores '' (not 'Untitled'),
// and a name that is not a string is stored as ''; what is drawn for it is
// the `untitledTrack` word, and the developer messages keep the English word.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import {
  appendTrackElement,
  makeFakeAdapter,
  mountEditor,
  makeAudioFile,
  settle,
  stubFetch,
  tick,
} from './helpers/editor-harness';
import { createArrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';
import { moveClipToTrack } from '../interactions/clip-rehome';
import { sampleClip } from './helpers/samples';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-clip');
  await import('../elements/daw-piano-roll');
  await import('../elements/daw-track-name');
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

  it('trackEl.name = "" on a live track stores "" (_requestTrackChange)', async () => {
    const editor = (await mountEditor()) as any;
    const el = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    (el as any).name = '';
    expect(editor.tracks[0].name).toBe('');
    expect((el as any).name).toBe('');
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

  it('updateTrack(id, { name: 0 }) on a <daw-track> waiting to enter: it enters with ""', async () => {
    const editor = (await mountEditor({
      adapter: null,
      html: '<daw-track kind="midi"></daw-track>',
    })) as any;
    const el = editor.querySelector('daw-track');
    editor.updateTrack(el.trackId, { name: 0 as never });
    editor.adapter = makeFakeAdapter().adapter;
    await tick(3);
    expect(editor._arrangement.getTracks()).toHaveLength(1);
    expect(editor.tracks[0].name).toBe('');
  });

  it('updateTrack(id, { name: 0 }) on a waiting <daw-track>: the element reads ""; a page set keeps its value', async () => {
    const editor = (await mountEditor({
      adapter: null,
      html: '<daw-track kind="midi"></daw-track><daw-track kind="midi"></daw-track>',
    })) as any;
    const [byEditor, byPage] = [...editor.querySelectorAll('daw-track')] as any[];
    editor.updateTrack(byEditor.trackId, { name: 0 as never });
    expect(byEditor.name).toBe('');
    // The page's own assignment is a plain property: it reads what was assigned.
    byPage.name = 0;
    expect(byPage.name).toBe(0);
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

  it('a clip with no name on a track named only whitespace: the header text is Untitled (#1109)', async () => {
    const editor = (await mountEditor()) as any;
    editor.setAttribute('clip-headers', '');
    await editor.addTrack({ name: '   ', midi: { notes: NOTES } });
    await tick(2);
    await editor.updateComplete;
    const header = editor.shadowRoot.querySelector('.clip-header span');
    expect(header?.textContent).toBe('Untitled');
  });

  it('a clip named only whitespace: the header text is the track name (#1109)', async () => {
    const editor = (await mountEditor()) as any;
    editor.setAttribute('clip-headers', '');
    const id = await editor.addTrack({ name: 'Vocals', midi: { notes: NOTES } });
    await tick(2);
    await editor.updateComplete;
    const clipId = editor.shadowRoot.querySelector('[data-clip-id]').dataset.clipId;
    editor.updateClip(id, clipId, { name: '   ' });
    await tick(2);
    await editor.updateComplete;
    const header = editor.shadowRoot.querySelector('.clip-header span');
    expect(header?.textContent).toBe('Vocals');
    // The whole name as a tooltip too: a long one is cut with an ellipsis (#1168)
    expect(header?.getAttribute('title')).toBe('Vocals');
  });

  it('a named clip keeps its name in the header when its track is renamed, as in the React editor (#1168)', async () => {
    const editor = (await mountEditor()) as any;
    editor.setAttribute('clip-headers', '');
    const id = await editor.addTrack({
      name: 'Vocals',
      kind: 'midi',
      clips: [{ name: 'Vocals', midiNotes: NOTES, start: 0 }],
    });
    await tick(2);
    await editor.updateComplete;
    editor.updateTrack(id, { name: 'Lead' });
    await tick(2);
    await editor.updateComplete;
    expect(editor.tracks.map((t: { name: string }) => t.name)).toEqual(['Lead']);
    const header = editor.shadowRoot.querySelector('.clip-header span');
    expect(header?.textContent).toBe('Vocals');
  });

  it("a clip with no name on a nameless track: the header text is the app's word", async () => {
    const editor = (await mountEditor()) as any;
    editor.setAttribute('clip-headers', '');
    editor.trackControlStrings = { untitledTrack: 'Sans titre' };
    await editor.addTrack({ midi: { notes: NOTES } });
    await tick(2);
    await editor.updateComplete;
    const header = editor.shadowRoot.querySelector('.clip-header span');
    expect(header?.textContent).toBe('Sans titre');
  });

  it("a loading clip with no name on a nameless track: the placeholder header is the app's word", async () => {
    // A fetch that never answers: the clip stays loading, drawn as a placeholder.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {}))
    );
    const editor = (await mountEditor({
      html: '<daw-track><daw-clip src="/a.wav" duration="1"></daw-clip></daw-track>',
      before: (e) => e.setAttribute('clip-headers', ''),
    })) as any;
    editor.trackControlStrings = { untitledTrack: 'Sans titre' };
    await tick(2);
    await editor.updateComplete;
    const header = editor.shadowRoot.querySelector('.clip-container.placeholder .clip-header span');
    expect(header?.textContent).toBe('Sans titre');
    expect(header?.getAttribute('title')).toBe('Sans titre');
  });

  it('a loading clip with no name on a track named only whitespace: the placeholder header is Untitled (#1109)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {}))
    );
    const editor = (await mountEditor({
      html: '<daw-track name="   "><daw-clip src="/a.wav" duration="1"></daw-clip></daw-track>',
      before: (e) => e.setAttribute('clip-headers', ''),
    })) as any;
    await tick(2);
    await editor.updateComplete;
    const header = editor.shadowRoot.querySelector('.clip-container.placeholder .clip-header span');
    expect(header?.textContent).toBe('Untitled');
  });

  it('a loading clip named only whitespace: the placeholder header is the track name (#1109)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {}))
    );
    const editor = (await mountEditor({
      html: '<daw-track name="Vocals"><daw-clip name="   " src="/a.wav" duration="1"></daw-clip></daw-track>',
      before: (e) => e.setAttribute('clip-headers', ''),
    })) as any;
    await tick(2);
    await editor.updateComplete;
    const header = editor.shadowRoot.querySelector('.clip-container.placeholder .clip-header span');
    expect(header?.textContent).toBe('Vocals');
  });

  it("a nameless <daw-track> waiting to enter: a linked name draws the app's word", async () => {
    const editor = (await mountEditor({
      adapter: null,
      html: '<daw-track id="late" kind="midi"></daw-track>',
    })) as any;
    editor.trackControlStrings = { untitledTrack: 'Sans titre' };
    const el = document.createElement('daw-track-name') as any;
    el.setAttribute('for', 'late');
    document.body.appendChild(el);
    await tick(2);
    await el.updateComplete;
    expect(editor.tracks).toHaveLength(1);
    expect(el.shadowRoot.querySelector('[part="name"]').textContent).toBe('Sans titre');
  });

  it('a clip error keeps the English word for the track', async () => {
    const editor = (await mountEditor()) as any;
    const id = await editor.addTrack({ midi: { notes: NOTES } });
    await expect(editor.addClip(id, { src: '/audio/take.mp3' })).rejects.toThrow(
      /audio clip on MIDI track "Untitled"/
    );
  });
});

// The developer messages (warnings, daw-clip-error, daw-recording-error)
// name a nameless track with the English word, one test per path.
describe('a developer message names a nameless track "Untitled"', () => {
  /** An editor collecting daw-clip-error details, warnings silenced. */
  async function collecting(html?: string): Promise<{ editor: any; errors: any[] }> {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errors: any[] = [];
    const editor = (await mountEditor({
      html,
      before: (e) =>
        e.addEventListener('daw-clip-error', (ev) => errors.push((ev as CustomEvent).detail)),
    })) as any;
    return { editor, errors };
  }

  function midiClipEl(start: number, duration = 1): any {
    const clip = document.createElement('daw-clip') as any;
    clip.midiNotes = NOTES;
    clip.setAttribute('start', String(start));
    clip.setAttribute('duration', String(duration));
    return clip;
  }

  async function namelessMidiTrack(editor: any, ...clips: HTMLElement[]): Promise<any> {
    const track = document.createElement('daw-track') as any;
    track.setAttribute('kind', 'midi');
    track.append(...clips);
    editor.appendChild(track);
    await tick(3);
    return track;
  }

  it('an audio clip declared on a nameless MIDI track (entry, kind)', async () => {
    const { errors } = await collecting(
      '<daw-track kind="midi"><daw-clip src="/a.mp3"></daw-clip></daw-track>'
    );
    await vi.waitFor(() => expect(errors).toHaveLength(1));
    expect(errors[0].error.message).toMatch(/audio clip on MIDI track "Untitled"/);
  });

  it('a declared clip that overlaps another (entry, overlap)', async () => {
    const { editor, errors } = await collecting();
    await namelessMidiTrack(editor, midiClipEl(0, 2), midiClipEl(1));
    await vi.waitFor(() => expect(errors).toHaveLength(1));
    expect(errors[0].error.message).toMatch(/on track "Untitled"/);
  });

  it('a clip moved by its start onto another (clip update, overlap)', async () => {
    const { editor, errors } = await collecting();
    const second = midiClipEl(2);
    await namelessMidiTrack(editor, midiClipEl(0), second);
    await settle(editor);
    expect(errors).toEqual([]);
    second.setAttribute('start', '0.5');
    await vi.waitFor(() => expect(errors).toHaveLength(1));
    expect(errors[0].error.message).toMatch(/on track "Untitled"/);
  });

  it('notes given to an audio clip with no src, on a nameless audio track (clip update, kind)', async () => {
    // A dropped file's clip has no src: notes would make it a MIDI clip.
    const { editor, errors } = await collecting();
    const { loaded } = await editor.loadFiles([makeAudioFile('drop.wav')]);
    const trackId: string = loaded[0];
    editor.updateTrack(trackId, { name: '' });
    const clipId: string = editor._arrangement.getTracks()[0].clips[0].id;
    editor.updateClip(trackId, clipId, { midiNotes: NOTES });
    expect(errors).toHaveLength(1);
    expect(errors[0].error.message).toMatch(/MIDI clip \(no src\) on audio track "Untitled"/);
  });

  it('a held clip taken over by an entering nameless track of the other kind (takeover, kind)', async () => {
    // The page moves an audio <daw-clip> into a new MIDI track and makes its
    // declaration MIDI before the track enters: the declaration fits the
    // track, the clip another track holds does not.
    stubFetch({ '/a.wav': 'ok' });
    const { editor, errors } = await collecting(
      '<daw-track name="A"><daw-clip src="/a.wav" duration="1"></daw-clip></daw-track>'
    );
    await settle(editor);
    const clip = editor.querySelector('daw-clip');
    const track = document.createElement('daw-track') as any;
    track.setAttribute('kind', 'midi');
    editor.appendChild(track);
    track.appendChild(clip);
    clip.removeAttribute('src');
    clip.midiNotes = NOTES;
    await vi.waitFor(() => expect(errors.length).toBeGreaterThan(0));
    expect(errors.map((e) => e.error.message)).toEqual([
      expect.stringMatching(/audio clip on MIDI track "Untitled"/),
    ]);
  });

  it('a held clip moved onto a clip of the entering nameless track during its entry (takeover, overlap)', async () => {
    // A daw-clip-error listener runs between the entry check and the
    // takeover: one that moves the held clip X onto the entering track's
    // clip Y makes the takeover's own overlap check refuse X.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errors: any[] = [];
    let move: (() => void) | null = null;
    const editor = (await mountEditor({
      before: (e) =>
        e.addEventListener('daw-clip-error', (ev) => {
          const detail = (ev as CustomEvent).detail;
          errors.push(detail);
          if (move && /overlaps/.test(detail.error.message)) {
            const run = move;
            move = null;
            run();
          }
        }),
    })) as any;
    const x = midiClipEl(0);
    const a = document.createElement('daw-track') as any;
    a.setAttribute('kind', 'midi');
    a.setAttribute('name', 'A');
    a.append(x);
    editor.appendChild(a);
    await tick(3);
    await settle(editor);
    move = () => editor.updateClip(a.trackId, x.clipId, { start: 2.5 });
    // Y at 2-3, Z at 2.2 (refused at entry: the listener moves X), then X.
    await namelessMidiTrack(editor, midiClipEl(2), midiClipEl(2.2), x);
    await settle(editor);
    const overlapsOfX = errors.filter(
      (d) => d.clipId === x.clipId && /overlaps/.test(d.error.message)
    );
    expect(overlapsOfX).toHaveLength(1);
    expect(overlapsOfX[0].error.message).toMatch(/overlaps clip .* on track "Untitled"/);
    // The check did its job: X stays on A, where the listener moved it.
    expect(editor._arrangement.getTracks()[0].clips.map((c: any) => c.id)).toEqual([x.clipId]);
  });

  it('a <daw-clip> moved into a nameless track of the other kind (clip-rehome)', () => {
    const audio = sampleClip({
      startSample: 0,
      durationSamples: 48000,
      sampleRate: 48000,
      sourceDurationSamples: 48000,
    });
    const from = { ...createTrack({ name: 'A', clips: [audio] }), id: 'from' };
    const to = { ...createTrack({ name: '', kind: 'midi', clips: [] }), id: 'to' };
    const arrangement = createArrangement({ tracks: [from, to] });
    const error = moveClipToTrack(arrangement, 'from', 'to', audio.id, 'midi');
    expect(error?.message).toMatch(/audio clip on MIDI track "Untitled"/);
  });

  it('startRecording onto a nameless MIDI track', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = (await mountEditor()) as any;
    const trackId = await editor.addTrack({ kind: 'midi' });
    await vi.waitFor(() => expect(editor.canPlay).toBe(true));
    const errors: any[] = [];
    editor.addEventListener('daw-recording-error', (e: CustomEvent) => errors.push(e.detail));
    await editor.startRecording({} as MediaStream, { trackId });
    expect(errors).toHaveLength(1);
    expect(errors[0].error.message).toMatch(/Cannot start recording: "Untitled" is a MIDI track/);
  });
});
