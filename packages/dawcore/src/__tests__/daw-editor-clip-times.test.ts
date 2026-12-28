/* eslint-disable @typescript-eslint/no-explicit-any */
// #1065 and #1066 in <daw-editor>: a MIDI clip without a duration plays the
// rest of its notes after its offset, and a clip time at the limit of clip
// times (2^22 s) is refused and reported with daw-clip-error, as an overlap is.
import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import { restoreFetch } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
  await import('../elements/daw-piano-roll');
});

let editors: HTMLElement[] = [];

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  // A fetch fails: an audio clip stays a loading clip.
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no network in this test')));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  for (const editor of editors) editor.remove();
  editors = [];
  restoreFetch();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function makeMockAdapter() {
  const ctx = {
    sampleRate: 48000,
    state: 'suspended' as AudioContextState,
    destination: {} as AudioDestinationNode,
    resume: vi.fn().mockResolvedValue(undefined),
    decodeAudioData: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  };
  return {
    audioContext: ctx as unknown as AudioContext,
    ppqn: 960,
    setTracks: vi.fn(),
    updateTrack: vi.fn(),
    setMusicalTime: vi.fn(),
    setTrackVolume: vi.fn(),
    setTrackPan: vi.fn(),
    setTrackMute: vi.fn(),
    setTrackSolo: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    init: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn(),
    isPlaying: vi.fn().mockReturnValue(false),
  };
}

const NOTES = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 }];

function makeEditor() {
  const editor = document.createElement('daw-editor') as any;
  const adapter = makeMockAdapter();
  editor.adapter = adapter;
  document.body.appendChild(editor);
  editors.push(editor);
  const clipErrors: any[] = [];
  editor.addEventListener('daw-clip-error', (e: CustomEvent) => clipErrors.push(e.detail));
  return { editor, adapter, clipErrors };
}

function settled(editor: any, trackId: string): Promise<'ready' | 'error'> {
  return new Promise((resolve) => {
    editor.addEventListener('daw-track-ready', (e: CustomEvent) => {
      if (e.detail.trackId === trackId) resolve('ready');
    });
    editor.addEventListener('daw-track-error', (e: CustomEvent) => {
      if (e.detail.trackId === trackId) resolve('error');
    });
  });
}

function midiClipEl(start: number, duration = 1) {
  const clip = document.createElement('daw-midi-clip') as any;
  clip.midiNotes = NOTES;
  clip.setAttribute('start', String(start));
  clip.setAttribute('duration', String(duration));
  return clip;
}

function midiTrack(...clips: HTMLElement[]) {
  const track = document.createElement('daw-track') as any;
  track.setAttribute('kind', 'midi');
  track.setAttribute('name', 'Keys');
  track.append(...clips);
  return track;
}

const LIMIT = 2 ** 22;
const clipsOf = (editor: any) => editor._arrangement.getTracks()[0].clips;

describe('a MIDI clip without a duration (#1065)', () => {
  it('plays the rest of its notes after the offset', async () => {
    const { editor, clipErrors } = makeEditor();
    const clip = document.createElement('daw-midi-clip') as any;
    clip.midiNotes = [{ ...NOTES[0], startBeat: 3 }];
    clip.setAttribute('offset', '0.25');
    const track = midiTrack(clip);
    editor.appendChild(track);
    expect(await settled(editor, track.trackId)).toBe('ready');
    expect(clipErrors).toEqual([]);
    // The note ends at beat 4, two seconds in.
    expect(clipsOf(editor)[0]).toMatchObject({ duration: 1.75, durationTicks: 3360 });
  });

  it('a clip that has entered keeps its length when duration 0 is asked for with new notes', async () => {
    const { editor, clipErrors } = makeEditor();
    const clip = midiClipEl(0, 3);
    const track = midiTrack(clip);
    editor.appendChild(track);
    await settled(editor, track.trackId);
    editor.updateClip(clip.clipId, {
      midiNotes: [{ midi: 62, name: 'D4', startBeat: 0, durationBeats: 0.5, velocity: 0.8 }],
      duration: 0,
    });
    expect(clipErrors).toEqual([]);
    expect(clipsOf(editor)[0].midiNotes[0].midi).toBe(62);
    expect(clipsOf(editor)[0].duration).toBe(3);
  });

  it('with an offset past its notes, is a quarter note long', async () => {
    const { editor, clipErrors } = makeEditor();
    const clip = document.createElement('daw-midi-clip') as any;
    clip.midiNotes = NOTES;
    clip.setAttribute('offset', '2');
    const track = midiTrack(clip, midiClipEl(0.5));
    editor.appendChild(track);
    expect(await settled(editor, track.trackId)).toBe('ready');
    // The clip that starts where it ends does not overlap it.
    expect(clipErrors).toEqual([]);
    expect(clipsOf(editor)[0]).toMatchObject({ offset: 2, duration: 0.5 });
  });

  it('is measured at the tempo of the song for a clip that would overlap it', async () => {
    const { editor, clipErrors } = makeEditor();
    editor.arrangement.setMusicalTime({ tempos: [{ tick: 0, bpm: 60 }], meters: [] });
    const clip = document.createElement('daw-midi-clip') as any;
    clip.midiNotes = NOTES;
    const next = midiClipEl(0.5);
    const track = midiTrack(clip, next);
    editor.appendChild(track);
    expect(await settled(editor, track.trackId)).toBe('ready');
    // Its beat lasts a second.
    expect(clipErrors.map((e) => e.clipId)).toEqual([next.clipId]);
    expect(clipsOf(editor)).toHaveLength(1);
  });
});

describe('a time set on a MIDI clip counts before the ticks it had', () => {
  it('its offset, its duration and its start', async () => {
    const { editor, clipErrors } = makeEditor();
    const clip = midiClipEl(0, 4); // the notes end at 0.5 s
    const track = midiTrack(clip);
    editor.appendChild(track);
    await settled(editor, track.trackId);
    clip.offset = 0.25;
    expect(clipsOf(editor)[0]).toMatchObject({ offset: 0.25, offsetTicks: 480, duration: 4 });
    clip.duration = 3;
    expect(clipsOf(editor)[0]).toMatchObject({
      offsetTicks: 480,
      duration: 3,
      durationTicks: 5760,
    });
    clip.start = 1;
    expect(clipsOf(editor)[0]).toMatchObject({ start: 1, startTick: 1920, durationTicks: 5760 });
    expect(clipErrors).toEqual([]);
  });
});

describe('a MIDI clip at the limit of clip times (#1066)', () => {
  it('a declared clip that starts at the limit is refused; the track enters with the rest', async () => {
    const { editor, clipErrors } = makeEditor();
    const far = midiClipEl(LIMIT);
    const track = midiTrack(midiClipEl(0), far);
    editor.appendChild(track);
    expect(await settled(editor, track.trackId)).toBe('ready');
    expect(clipErrors.map((e) => e.clipId)).toEqual([far.clipId]);
    expect(clipErrors[0].error).toBeInstanceOf(RangeError);
    expect(clipErrors[0].error.message).toMatch(/start must be less than 4194304 seconds/);
    expect(clipsOf(editor)).toHaveLength(1);
  });

  it('a clip added to a track that has entered, ending past the limit, is refused', async () => {
    const { editor, clipErrors } = makeEditor();
    const track = midiTrack(midiClipEl(0));
    editor.appendChild(track);
    await settled(editor, track.trackId);
    const far = midiClipEl(LIMIT - 0.5);
    track.appendChild(far);
    await vi.waitFor(() => expect(clipErrors.map((e) => e.clipId)).toEqual([far.clipId]));
    expect(clipErrors[0].error.message).toMatch(/the end \(start \+ duration\) must be less/);
    expect(clipsOf(editor)).toHaveLength(1);
  });

  it("a <daw-audio-clip>'s start set to the limit changes nothing and is reported", async () => {
    const { editor, clipErrors } = makeEditor();
    const clip = midiClipEl(0);
    const track = midiTrack(clip);
    editor.appendChild(track);
    await settled(editor, track.trackId);
    const before = clipsOf(editor)[0];
    expect(() => {
      clip.start = LIMIT;
    }).not.toThrow();
    expect(clipsOf(editor)[0]).toBe(before);
    expect(clip.start).toBe(0);
    expect(clipErrors.map((e) => e.clipId)).toEqual([clip.clipId]);
    expect(clipErrors[0].error).toBeInstanceOf(RangeError);
  });

  it('a bpm that would move a clip to the limit is ignored, and the tempo stays', async () => {
    const { editor, adapter } = makeEditor();
    // At 120 BPM the clip starts at a quarter of the limit; at 29 BPM it
    // would start past it.
    const track = midiTrack(midiClipEl(LIMIT / 4));
    editor.appendChild(track);
    await settled(editor, track.trackId);
    const before = clipsOf(editor)[0].start;
    editor.bpm = 29;
    expect(editor.bpm).toBe(120);
    expect(clipsOf(editor)[0].start).toBe(before);
    const told = adapter.setMusicalTime.mock.calls.map(([time]) => time?.tempos[0]?.bpm);
    expect(told).not.toContain(29);
    editor.bpm = 60;
    expect(editor.bpm).toBe(60);
    expect(clipsOf(editor)[0].start).toBe(before * 2);
  });
});
