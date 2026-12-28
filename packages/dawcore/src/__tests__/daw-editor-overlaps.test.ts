/* eslint-disable @typescript-eslint/no-explicit-any */
// #859: clips on a track do not overlap (the maintainer's rule of #748). A
// clip that would overlap another is refused and reported with
// daw-clip-error, as a clip of the wrong kind is (#756); the track stays.
import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import { restoreFetch } from './helpers/editor-harness';
import { clipEndUnits, clipTimeUnits } from '@waveform-playlist/core';
import { toSamples } from './helpers/samples';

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

const startsOf = (editor: any, trackId: string) =>
  editor._arrangement
    .getTracks()
    .find((t: any) => t.id === trackId)
    .clips.map((c: any) => toSamples(c.start ?? 0, 48000));

describe('clips that would overlap are refused (#859)', () => {
  it('a declared clip that overlaps an earlier one is refused; the track enters with the rest', async () => {
    const { editor, adapter, clipErrors } = makeEditor();
    const first = midiClipEl(0, 2);
    const second = midiClipEl(1);
    const third = midiClipEl(2);
    const track = midiTrack(first, second, third);
    editor.appendChild(track);

    expect(await settled(editor, track.trackId)).toBe('ready');
    expect(clipErrors).toHaveLength(1);
    expect(clipErrors[0].clipId).toBe(second.clipId);
    expect(clipErrors[0].error.message).toMatch(/overlaps clip .* on track "Keys"/);
    expect(adapter.setTracks.mock.lastCall![0][0].clips).toHaveLength(2);
  });

  it('clips that touch in seconds both enter (round-end, #859 review)', async () => {
    // Rounded apart, 1.000011 s + 0.500077 s ended one sample past 1.500088 s.
    const { editor, clipErrors } = makeEditor();
    const track = midiTrack(midiClipEl(1.000011, 0.500077), midiClipEl(1.500088));
    editor.appendChild(track);
    expect(await settled(editor, track.trackId)).toBe('ready');
    expect(clipErrors).toEqual([]);
    const [a, b] = editor._arrangement.getTracks()[0].clips;
    expect(clipEndUnits(a)).toBe(clipTimeUnits(b.start));
  });

  it('addClip where the clip would overlap rejects and adds nothing', async () => {
    const { editor } = makeEditor();
    const track = document.createElement('daw-track') as any;
    track.setAttribute('name', 'Audio');
    const a = document.createElement('daw-audio-clip') as any;
    a.setAttribute('src', '/a.wav');
    a.setAttribute('duration', '2');
    track.append(a);
    editor.appendChild(track);
    // The fetch fails: the clip stays a loading clip of known length (0 to 2 s).
    await settled(editor, track.trackId);
    await expect(
      editor.addClip(track.trackId, { src: '/b.wav', start: 1, duration: 1 })
    ).rejects.toThrow(/overlaps/);
    expect(editor._arrangement.getTracks()[0].clips).toHaveLength(1);
  });

  it('updateClip onto another clip changes nothing and reports it', async () => {
    const { editor, clipErrors } = makeEditor();
    const a = midiClipEl(0);
    const b = midiClipEl(2);
    const track = midiTrack(a, b);
    editor.appendChild(track);
    await settled(editor, track.trackId);
    const before = startsOf(editor, track.trackId);
    const canUndo = editor.canUndo;

    expect(() => editor.updateClip(a.clipId, { start: 1.5 })).not.toThrow();
    expect(startsOf(editor, track.trackId)).toEqual(before);
    expect(editor.canUndo).toBe(canUndo);
    expect(clipErrors).toHaveLength(1);
    expect(clipErrors[0].clipId).toBe(a.clipId);
    expect(clipErrors[0].error.message).toMatch(/overlaps/);
  });

  it("a <daw-audio-clip>'s start set onto another clip changes nothing and reports it", async () => {
    const { editor, clipErrors } = makeEditor();
    const a = midiClipEl(0);
    const b = midiClipEl(2);
    const track = midiTrack(a, b);
    editor.appendChild(track);
    await settled(editor, track.trackId);

    a.start = 1.5;
    expect(a.start).toBe(0);
    expect(clipErrors.map((e) => e.clipId)).toEqual([a.clipId]);
  });

  it('a clip still loading is refused the same way', async () => {
    const { editor, clipErrors } = makeEditor();
    const track = document.createElement('daw-track') as any;
    track.setAttribute('name', 'Audio');
    const a = document.createElement('daw-audio-clip') as any;
    a.setAttribute('src', '/a.wav');
    a.setAttribute('duration', '1');
    const b = document.createElement('daw-audio-clip') as any;
    b.setAttribute('src', '/b.wav');
    b.setAttribute('start', '2');
    b.setAttribute('duration', '1');
    track.append(a, b);
    editor.appendChild(track);
    // The fetches fail: both clips stay loading clips.
    await settled(editor, track.trackId);
    clipErrors.length = 0;

    expect(() => editor.updateClip(b.clipId, { start: 0.5 })).not.toThrow();
    expect(clipErrors.map((e) => e.clipId)).toEqual([b.clipId]);
    expect(clipErrors[0].error.message).toMatch(/overlaps/);
  });
});
