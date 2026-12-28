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

const NOTES = [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }];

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
    clip.midiNotes = NOTES;
    clip.setAttribute('offset', '0.25');
    const track = midiTrack(clip);
    editor.appendChild(track);
    expect(await settled(editor, track.trackId)).toBe('ready');
    expect(clipErrors).toEqual([]);
    // The source of a MIDI clip lasts at least 1 s (the notes end at 0.5 s).
    expect(clipsOf(editor)[0].duration).toBe(0.75);
  });

  it('a clip that has entered keeps its length when duration 0 is asked for with new notes', async () => {
    const { editor, clipErrors } = makeEditor();
    const clip = midiClipEl(0, 3);
    const track = midiTrack(clip);
    editor.appendChild(track);
    await settled(editor, track.trackId);
    editor.updateClip(clip.clipId, {
      midiNotes: [{ midi: 62, name: 'D4', time: 0, duration: 0.25, velocity: 0.8 }],
      duration: 0,
    });
    expect(clipErrors).toEqual([]);
    expect(clipsOf(editor)[0].midiNotes[0].midi).toBe(62);
    expect(clipsOf(editor)[0].duration).toBe(3);
  });

  it('with an offset past its notes, is refused', async () => {
    const { editor, clipErrors } = makeEditor();
    const clip = document.createElement('daw-midi-clip') as any;
    clip.midiNotes = NOTES;
    clip.setAttribute('offset', '2');
    const track = midiTrack(clip, midiClipEl(5));
    editor.appendChild(track);
    expect(await settled(editor, track.trackId)).toBe('ready');
    expect(clipErrors.map((e) => e.clipId)).toEqual([clip.clipId]);
    expect(clipErrors[0].error).toBeInstanceOf(RangeError);
    // Without a duration the source is the notes' span, at least 1 s, not the offset.
    expect(String(clipErrors[0].error)).toMatch(
      /offset 2 is at or past the end of the source \(1 s\)/
    );
    expect(clipsOf(editor)).toHaveLength(1);
  });
});

describe("a MIDI clip's source covers its window (#1093)", () => {
  it('a declared offset and duration past the notes give a source as long as the window', async () => {
    const { editor, clipErrors } = makeEditor();
    const clip = midiClipEl(0, 4);
    clip.setAttribute('offset', '1');
    const track = midiTrack(clip);
    editor.appendChild(track);
    expect(await settled(editor, track.trackId)).toBe('ready');
    expect(clipErrors).toEqual([]);
    expect(clipsOf(editor)[0]).toMatchObject({ offset: 1, duration: 4, sourceDuration: 5 });
  });

  it('an offset set on a clip longer than its notes is taken, and the source grows with it', async () => {
    const { editor, clipErrors } = makeEditor();
    const clip = midiClipEl(0, 4); // the notes end at 0.5 s
    const track = midiTrack(clip);
    editor.appendChild(track);
    await settled(editor, track.trackId);
    expect(clipsOf(editor)[0].sourceDuration).toBe(4);
    clip.offset = 0.25;
    expect(clipErrors).toEqual([]);
    expect(clipsOf(editor)[0]).toMatchObject({ offset: 0.25, duration: 4, sourceDuration: 4.25 });
  });
});

describe("a MIDI clip's source ends at its end in the source, counted from the parts (#1064)", () => {
  // A start 0.45 of a unit past 2 s, an offset 0.3 of a unit past a whole
  // number and a duration 0.1 of a unit past 4 s: the length on the grid is
  // 4 s and one unit (the end, 0.55 past, rounds up; the start rounds down),
  // so the end in the source is one unit past the whole number. The unit of
  // offset + duration (0.4 past), and the parts from a start of 0, are not.
  const U = 282_240_000;
  const START = 2 + 0.45 / U;
  const DURATION = 4 + 0.1 / U;
  const units = (seconds: number) => Math.round(seconds * U);

  it('on entry', async () => {
    const { editor, clipErrors } = makeEditor();
    const clip = midiClipEl(START, DURATION);
    clip.setAttribute('offset', String(1 + 0.3 / U));
    const track = midiTrack(clip);
    editor.appendChild(track);
    expect(await settled(editor, track.trackId)).toBe('ready');
    expect(clipErrors).toEqual([]);
    expect(units(clipsOf(editor)[0].sourceDuration)).toBe(5 * U + 1);
  });

  it('when its offset changes', async () => {
    const { editor, clipErrors } = makeEditor();
    const clip = midiClipEl(START, DURATION);
    const track = midiTrack(clip);
    editor.appendChild(track);
    await settled(editor, track.trackId);
    clip.offset = 0.25 + 0.3 / U;
    expect(clipErrors).toEqual([]);
    expect(units(clipsOf(editor)[0].sourceDuration)).toBe(4.25 * U + 1);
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
