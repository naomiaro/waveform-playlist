// #1126: an audio clip and a MIDI clip are two elements, two config types and
// two shapes in `editor.tracks`. The track decides the kind of a clip a call
// adds, and a field of the other kind is refused.
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { createClipFromSeconds } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';
import {
  appendTrackElement,
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  settle,
  tick,
} from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';
import type { AudioClipConfig, ClipConfig, MidiClipConfig } from '../types';

beforeAll(async () => {
  await import('../index');
});

const editors: HTMLElement[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const NOTES = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 }];
const NO_SOUND = { midiNotes: NOTES, start: 0, duration: 1 };

async function mounted(options: Parameters<typeof mountEditor>[0] = {}) {
  const editor = await mountEditor(options);
  editors.push(editor);
  const errors: Array<{ clipId: string; error: Error }> = [];
  editor.addEventListener('daw-clip-error', (e) => errors.push((e as CustomEvent).detail));
  return { editor, errors };
}
const arranged = (editor: DawEditorElement) =>
  (editor.arrangement as Arrangement).getTracks().map((t) => t.clips.map((c) => c.id));
const silence = () => vi.spyOn(console, 'warn').mockImplementation(() => {});

describe('addClip() on a MIDI track', () => {
  it('resolves with the id once the clip is in the arrangement; no daw-clip-ready, no undo step', async () => {
    const { editor } = await mounted();
    const trackId = await editor.addTrack({ name: 'Keys', kind: 'midi' });
    const ready = vi.fn();
    editor.addEventListener('daw-clip-ready', ready);

    const id = await editor.addClip(trackId, { ...NO_SOUND, midiChannel: 9 });

    expect(arranged(editor)).toEqual([[id]]);
    expect(editor.tracks[0].clips[0]).toEqual({
      kind: 'drop',
      clipId: id,
      start: 0,
      duration: 1,
      offset: 0,
      name: '',
      midiNotes: NOTES,
      midiChannel: 9,
      midiProgram: null,
    });
    expect(ready).not.toHaveBeenCalled();
    expect(editor.canUndo).toBe(false);
  });

  it('a track still waiting: the call resolves when the clip enters with it', async () => {
    const { editor } = await mounted({ adapter: null });
    const added = editor.addTrack({ name: 'Keys', kind: 'midi' });
    const trackId = editor.tracks[0].trackId;
    const settled = vi.fn();
    const clip = editor.addClip(trackId, NO_SOUND);
    void clip.then(settled);
    await tick(3);
    expect(settled).not.toHaveBeenCalled();

    (editor as unknown as { adapter: unknown }).adapter = makeFakeAdapter().adapter;
    await added;
    expect(arranged(editor)).toEqual([[await clip]]);
  });

  it('a waiting <daw-track kind="midi">: its element says the kind', async () => {
    const { editor } = await mounted({
      adapter: null,
      html: '<daw-track name="Keys" kind="midi"></daw-track>',
    });
    const trackId = editor.tracks[0].trackId;
    await expect(
      editor.addClip(trackId, { src: '/a.wav' } satisfies AudioClipConfig)
    ).rejects.toThrow(/src is a field of an audio clip/);
    const clip = editor.addClip(trackId, NO_SOUND);
    (editor as unknown as { adapter: unknown }).adapter = makeFakeAdapter().adapter;
    expect(arranged(editor)).toEqual([[await clip]]);
  });

  it.each(['live', 'waiting'])(
    'an adapter that throws on the change: the clip stays, and the call that made the change rejects (%s track)',
    async (state) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      silence();
      const down = new Error('adapter down');
      const fake = makeFakeAdapter();
      const { editor } = await mounted({ adapter: state === 'live' ? fake.adapter : null });
      const track = editor.addTrack({ name: 'Keys', kind: 'midi' });
      if (state === 'live') await track;
      const adapter = fake.adapter as unknown as Record<string, unknown>;
      for (const call of ['setTracks', 'updateTrack', 'addTrack']) {
        if (!(call in adapter)) continue;
        adapter[call] = vi.fn(() => {
          throw down;
        });
      }
      const clip = editor.addClip(editor.tracks[0].trackId, NO_SOUND);
      if (state === 'live') {
        await expect(clip).rejects.toBe(down);
      } else {
        // The entry is addTrack()'s change (#1130): it rejects, and addClip()
        // resolves, as for an audio clip.
        const refused = expect(track).rejects.toBe(down);
        (editor as unknown as { adapter: unknown }).adapter = adapter;
        await refused;
        await expect(clip).resolves.toEqual(expect.any(String));
      }
      expect(arranged(editor)[0]).toHaveLength(1);
    }
  );

  it('an abort before the waiting track enters rejects with the reason, and the clip never enters', async () => {
    const { editor } = await mounted({ adapter: null });
    const added = editor.addTrack({ name: 'Keys', kind: 'midi' });
    const caller = new AbortController();
    const clip = editor.addClip(editor.tracks[0].trackId, NO_SOUND, { signal: caller.signal });
    const reason = new Error('page abort');
    caller.abort(reason);
    await expect(clip).rejects.toBe(reason);
    (editor as unknown as { adapter: unknown }).adapter = makeFakeAdapter().adapter;
    await added;
    expect(arranged(editor)).toEqual([[]]);
  });

  it('a clip another subscriber removes on arrival rejects the call', async () => {
    const { editor } = await mounted();
    const trackId = await editor.addTrack({ name: 'Keys', kind: 'midi' });
    const arrangement = editor.arrangement as Arrangement;
    const stop = arrangement.subscribe(() => {
      const [clip] = arrangement.getTracks()[0].clips;
      if (clip) arrangement.removeClip(clip.id);
    });
    await expect(editor.addClip(trackId, NO_SOUND)).rejects.toThrow(/was removed before/);
    stop();
    expect(arranged(editor)).toEqual([[]]);
  });

  it('a clip a later subscriber removes as it enters with its waiting track rejects the call', async () => {
    const { editor } = await mounted({ adapter: null });
    const added = editor.addTrack({ kind: 'midi' });
    const clip = editor.addClip(editor.tracks[0].trackId, NO_SOUND);
    const refused = expect(clip).rejects.toThrow(/was removed before/);
    const arrangement = editor.arrangement as Arrangement;
    arrangement.subscribe(() => {
      const held = arrangement.getTracks()[0]?.clips[0];
      if (held) arrangement.removeClip(held.id);
    });
    (editor as unknown as { adapter: unknown }).adapter = makeFakeAdapter().adapter;
    await added;
    await refused;
    expect(arranged(editor)).toEqual([[]]);
  });

  it('an overlap rejects the call', async () => {
    silence();
    const { editor } = await mounted();
    const trackId = await editor.addTrack({ kind: 'midi', clips: [NO_SOUND] });
    await expect(editor.addClip(trackId, NO_SOUND)).rejects.toThrow(/overlap/);
    expect(arranged(editor)[0]).toHaveLength(1);
  });
});

describe('updateClip() of a MIDI clip', () => {
  it('the values it has change nothing; notes that cannot be played are left out with a warning', async () => {
    const warn = silence();
    const { editor } = await mounted();
    const trackId = await editor.addTrack({ kind: 'midi' });
    const id = await editor.addClip(trackId, NO_SOUND);
    const tracks = () => (editor.arrangement as Arrangement).getTracks();
    const before = tracks();
    editor.updateClip(id, { start: 0, midiNotes: editor.tracks[0].clips[0].midiNotes });
    expect(tracks()).toBe(before);
    expect(editor.canUndo).toBe(false);

    const good = { ...NOTES[0], midi: 62 };
    editor.updateClip(id, { midiNotes: [{ ...NOTES[0], startBeat: NaN }, good] });
    expect(editor.tracks[0].clips[0].midiNotes).toEqual([good]);
    expect(warn.mock.calls.map(String)).toEqual([expect.stringMatching(/MIDI note 0 is left out/)]);
  });

  it.each([
    ['midiChannel', 5],
    ['midiProgram', 24],
    ['duration', 2],
  ] as const)('a change of %s alone is one', async (field, value) => {
    const { editor } = await mounted();
    const id = await editor.addClip(await editor.addTrack({ kind: 'midi' }), NO_SOUND);
    editor.updateClip(id, { [field]: value });
    expect(editor.tracks[0].clips[0]).toMatchObject({ [field]: value, midiNotes: NOTES });
    expect(editor.canUndo).toBe(true);
  });

  it('midiNotes: null takes the notes away, and an Undo brings them back', async () => {
    const { editor } = await mounted();
    const id = await editor.addClip(await editor.addTrack({ kind: 'midi' }), NO_SOUND);
    editor.updateClip(id, { midiNotes: null } as unknown as Partial<ClipConfig>);
    expect(editor.tracks[0].clips[0].midiNotes).toEqual([]);
    editor.undo();
    expect(editor.tracks[0].clips[0].midiNotes).toEqual(NOTES);
  });

  it('an empty name keeps the name', async () => {
    const { editor } = await mounted();
    const trackId = await editor.addTrack({ kind: 'midi' });
    const id = await editor.addClip(trackId, { ...NO_SOUND, name: 'Riff' });
    editor.updateClip(id, { name: '', midiChannel: 3 });
    expect(editor.tracks[0].clips[0]).toMatchObject({ name: 'Riff', midiChannel: 3 });
  });

  it('a field that is undefined is not given', async () => {
    const { editor } = await mounted();
    const trackId = await editor.addTrack({ kind: 'midi' });
    const id = await editor.addClip(trackId, { ...NO_SOUND, start: 3 });
    editor.updateClip(id, { start: undefined, midiNotes: undefined, midiChannel: 2 });
    expect(editor.tracks[0].clips[0]).toMatchObject({
      start: 3,
      midiNotes: NOTES,
      midiChannel: 2,
    });
  });
});

describe('a field of the other kind', () => {
  it('addClip() on an audio track rejects notes, names the field and says how to make a MIDI track', async () => {
    const { editor } = await mounted();
    const trackId = await editor.addTrack({ name: 'Vox' });
    const mixed = { src: '/a.wav', midiNotes: NOTES } as unknown as ClipConfig;
    await expect(editor.addClip(trackId, mixed)).rejects.toThrow(
      /^addClip: midiNotes is a field of a MIDI clip.*kind: 'midi'/
    );
    expect(arranged(editor)).toEqual([[]]);
  });

  it.each([
    ['src', '/a.wav'],
    ['peaksSrc', '/a.dat'],
    ['gain', 0.5],
    ['fadeIn', 0.1],
    ['fadeOut', 0.1],
    ['fadeInType', 'linear'],
    ['fadeOutType', 'linear'],
  ])('addClip() on a MIDI track rejects %s; null is not given', async (field, value) => {
    const { editor } = await mounted();
    const trackId = await editor.addTrack({ kind: 'midi' });
    const config = (given: unknown) => ({ ...NO_SOUND, [field]: given }) as unknown as ClipConfig;
    await expect(editor.addClip(trackId, config(value))).rejects.toThrow(
      'addClip: ' + field + ' is a field of an audio clip, and the clip is on a MIDI track'
    );
    await expect(editor.addClip(trackId, config(null))).resolves.toEqual(expect.any(String));
  });

  it('addTrack() refuses that clip with daw-clip-error; the track enters with the rest', async () => {
    silence();
    const { editor, errors } = await mounted();
    await editor.addTrack({
      name: 'Keys',
      kind: 'midi',
      clips: [
        { ...NO_SOUND, name: 'Loud', gain: 0.5 } as unknown as MidiClipConfig,
        { ...NO_SOUND, name: 'Kept' },
      ],
    });
    expect(editor.tracks[0].clips.map((c) => c.name)).toEqual(['Kept']);
    expect(errors.map((e) => e.error.message)).toEqual([
      expect.stringMatching(/^addTrack: clip "Loud": gain is a field of an audio clip/),
    ]);
    expect(editor.tracks[0]).not.toHaveProperty('refusedClips');
  });

  it('the message calls a clip with no name by its URL, without the query string', async () => {
    silence();
    const { editor, errors } = await mounted();
    editor.insertAdjacentHTML(
      'beforeend',
      '<daw-track kind="midi"><daw-audio-clip src="https://a.test/x.wav?token=secret"></daw-audio-clip></daw-track>'
    );
    await vi.waitFor(() => expect(errors).toHaveLength(1));
    expect(errors[0].error.message).toContain('clip "https://a.test/x.wav" is an audio clip');
  });

  it('a waiting track does not list its refused clips', async () => {
    const { editor } = await mounted({ adapter: null });
    void editor.addTrack({ kind: 'midi', clips: [{ src: '/a.wav' }, NO_SOUND] });
    expect(editor.tracks[0].clips).toHaveLength(1);
    expect(editor.tracks[0]).not.toHaveProperty('refusedClips');
  });
});

describe('what a waiting track lists', () => {
  it('a MIDI clip with no fades or source, an audio clip with no notes', async () => {
    const { editor } = await mounted({ adapter: null });
    void editor.addTrack({ kind: 'midi', clips: [{ start: 1 }] });
    void editor.addTrack({ clips: [{ src: '/a.wav' }] });
    const [[midi], [audio]] = editor.tracks.map((t) => t.clips);
    expect(midi).toMatchObject({ start: 1, midiNotes: [] });
    for (const field of ['src', 'gain', 'fadeIn', 'fadeInType']) {
      expect(midi).not.toHaveProperty(field);
    }
    expect(audio).toMatchObject({ src: '/a.wav', gain: 1 });
    expect(audio).not.toHaveProperty('midiNotes');
  });
});

describe('an audio clip element with no src', () => {
  it('is refused with daw-clip-error', async () => {
    silence();
    const { editor, errors } = await mounted();
    await appendTrackElement(editor, { name: 'Vox', clips: [{ name: 'Empty' }] });
    await vi.waitFor(() => expect(errors).toHaveLength(1));
    expect(errors[0].error.message).toBe(
      'clip "Empty" on track "Vox" has no src: there is no audio to load.'
    );
    expect(arranged(editor)).toEqual([[]]);
  });
});

describe('an app puts an audio clip under the id of a <daw-midi-clip>', () => {
  const MIDI_TRACK =
    '<daw-track kind="midi" name="Keys"><daw-midi-clip duration="1"></daw-midi-clip></daw-track>';
  const midiTrackOf = (...clips: Element[]) => {
    const trackEl = document.createElement('daw-track');
    trackEl.setAttribute('kind', 'midi');
    trackEl.append(...clips);
    return trackEl;
  };
  /** The track of the element bounced to audio: its clip keeps the id. */
  const bounce = (editor: DawEditorElement, clipId: string) => {
    const arrangement = editor.arrangement as Arrangement;
    const track = arrangement.getTracks().find((t) => t.clips.some((c) => c.id === clipId))!;
    const audio = createClipFromSeconds({ start: 0, audioBuffer: makeAudioBuffer(1) });
    arrangement.updateTrack(track.id, (current) => ({
      ...current,
      kind: 'audio',
      clips: [{ ...audio, id: clipId }],
    }));
  };

  it('the element moved into a new MIDI track: the clip is refused there and stays', async () => {
    silence();
    const { editor, errors } = await mounted({ html: MIDI_TRACK });
    await settle(editor);
    const el = editor.querySelector('daw-midi-clip')!;
    bounce(editor, el.clipId);
    editor.append(midiTrackOf(el));
    await vi.waitFor(() => expect(errors).toHaveLength(1));
    expect(errors[0].error.message).toMatch(/audio clip on MIDI track/);
    expect(arranged(editor).flat()).toEqual([el.clipId]);
  });

  it('the refused clip takes no place: a MIDI clip at the same time moves in', async () => {
    silence();
    const { editor, errors } = await mounted({ html: MIDI_TRACK + MIDI_TRACK });
    await settle(editor);
    const [stays, bounced] = [...editor.querySelectorAll('daw-midi-clip')];
    bounce(editor, bounced.clipId);
    const entering = midiTrackOf(stays, bounced);
    editor.append(entering);
    await vi.waitFor(() => expect(errors).toHaveLength(1));
    expect(errors[0].clipId).toBe(bounced.clipId);
    const track = (editor.arrangement as Arrangement)
      .getTracks()
      .find((t) => t.id === entering.trackId);
    expect(track?.clips.map((c) => c.id)).toEqual([stays.clipId]);
  });
});

describe('a clip element inside another element of its track', () => {
  it('leaves the arrangement when the page removes that element', async () => {
    const { editor } = await mounted({
      html: '<daw-track kind="midi"><div><daw-midi-clip></daw-midi-clip></div></daw-track>',
    });
    await settle(editor);
    expect(arranged(editor)[0]).toHaveLength(1);
    editor.querySelector('div')!.remove();
    await vi.waitFor(() => expect(arranged(editor)[0]).toHaveLength(0));
  });
});

describe('the warnings', () => {
  const about = (warn: ReturnType<typeof silence>, text: string) =>
    warn.mock.calls.filter(([message]) => String(message).includes(text));

  it('a <daw-clip> left in the page warns once per editor, on connect or when added', async () => {
    const warn = silence();
    const LEFT = '<daw-track name="A"><daw-clip src="/a.wav"></daw-clip></daw-track>';
    const { editor } = await mounted({ html: LEFT });
    expect(about(warn, '<daw-clip> is not an element any more')).toHaveLength(1);
    editor.insertAdjacentHTML('beforeend', LEFT);
    await tick(3);
    expect(about(warn, '<daw-clip> is not an element any more')).toHaveLength(1);

    const { editor: second } = await mounted();
    expect(about(warn, '<daw-clip> is not an element any more')).toHaveLength(1);
    second.insertAdjacentHTML('beforeend', LEFT);
    await tick(3);
    expect(about(warn, '<daw-clip> is not an element any more')).toHaveLength(2);
  });

  it("a <daw-clip> of an editor inside is not the outer editor's", async () => {
    const warn = silence();
    await mounted({
      html: '<daw-editor><daw-track><daw-clip src="/a.wav"></daw-clip></daw-track></daw-editor>',
    });
    expect(about(warn, '<daw-clip> is not an element any more')).toHaveLength(0);
  });

  it('an editor with the two elements does not warn', async () => {
    const warn = silence();
    const { editor } = await mounted({
      html: '<daw-track kind="midi"><daw-midi-clip></daw-midi-clip></daw-track>',
    });
    await settle(editor);
    expect(warn).not.toHaveBeenCalled();
    expect(arranged(editor)[0]).toHaveLength(1);
  });

  it('a src on a <daw-midi-clip> warns that no file is loaded; the clip enters', async () => {
    const warn = silence();
    const { editor, errors } = await mounted({
      html: '<daw-track kind="midi"><daw-midi-clip src="/song.mid"></daw-midi-clip></daw-track>',
    });
    await settle(editor);
    expect(about(warn, 'its src is ignored')).toHaveLength(1);
    expect(errors).toEqual([]);
    expect(arranged(editor)[0]).toHaveLength(1);
  });
});

describe.each([
  ['daw-audio-clip', 'daw-midi-clip', 'audio'],
  ['daw-midi-clip', 'daw-audio-clip', 'midi'],
] as const)('a <%s>', (tag, other, kind) => {
  it('is refused on a track of the other kind, also when appended to one that has entered', async () => {
    silence();
    const { editor, errors } = await mounted();
    const trackEl = await appendTrackElement(editor, {
      name: 'T',
      kind: kind === 'midi' ? 'audio' : 'midi',
    });
    const el = document.createElement(tag);
    if (tag === 'daw-audio-clip') el.setAttribute('src', '/a.wav');
    trackEl.append(el);
    await vi.waitFor(() => expect(errors).toHaveLength(1));
    expect(errors[0].clipId).toBe(el.clipId);
    expect(errors[0].error.message).toMatch(
      kind === 'midi' ? /MIDI clip on audio track "T"/ : /audio clip on MIDI track "T"/
    );
    expect(arranged(editor)).toEqual([[]]);
    expect(trackEl.querySelector(other)).toBeNull();
  });
});
