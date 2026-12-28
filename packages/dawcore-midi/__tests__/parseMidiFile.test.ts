import { describe, it, expect, vi, afterEach } from 'vitest';
import { Midi } from '@tonejs/midi';
import type { MidiNoteData } from '@waveform-playlist/core';
import { parseMidiFile, parseMidiUrl, getEndBeat } from '../src/parseMidiFile';

/**
 * Helper: create a minimal MIDI ArrayBuffer using @tonejs/midi's Midi constructor.
 */
function createTestMidi(options?: {
  name?: string;
  bpm?: number;
  timeSignature?: [number, number];
  tracks?: Array<{
    name?: string;
    channel?: number;
    instrument?: string;
    notes: Array<{
      midi: number;
      time: number;
      duration: number;
      velocity?: number;
    }>;
  }>;
}): ArrayBuffer {
  const midi = new Midi();

  if (options?.name) {
    midi.name = options.name;
  }

  if (options?.bpm) {
    // Must use setTempo() API — directly assigning header.tempos creates
    // invalid MIDI binary data that causes infinite loops on re-parse
    midi.header.setTempo(options.bpm);
  }

  if (options?.timeSignature) {
    midi.header.timeSignatures.push({
      ticks: 0,
      timeSignature: options.timeSignature,
      measures: 0,
    });
  }

  for (const trackDef of options?.tracks ?? []) {
    const track = midi.addTrack();
    if (trackDef.name) track.name = trackDef.name;
    if (trackDef.channel !== undefined) track.channel = trackDef.channel;
    if (trackDef.instrument) track.instrument.name = trackDef.instrument;

    for (const note of trackDef.notes) {
      track.addNote({
        midi: note.midi,
        time: note.time,
        duration: note.duration,
        velocity: note.velocity ?? 0.8,
      });
    }
  }

  // Copy into a fresh ArrayBuffer: .buffer on a Uint8Array is typed
  // ArrayBufferLike (could be a SharedArrayBuffer), which TS rejects where
  // ArrayBuffer is required.
  const bytes = midi.toArray();
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

describe('parseMidiFile', () => {
  it('parses a single-track MIDI file', () => {
    const buffer = createTestMidi({
      name: 'Test Song',
      bpm: 140,
      timeSignature: [4, 4],
      tracks: [
        {
          name: 'Piano',
          channel: 0,
          notes: [
            { midi: 60, time: 0, duration: 0.5, velocity: 0.9 },
            { midi: 64, time: 0.5, duration: 0.5, velocity: 0.7 },
            { midi: 67, time: 1.0, duration: 1.0, velocity: 0.8 },
          ],
        },
      ],
    });

    const result = parseMidiFile(buffer);

    expect(result.name).toBe('Test Song');
    // BPM has minor precision loss from MIDI's microseconds-per-beat integer format
    expect(result.musicalTime.tempos).toEqual([{ tick: 0, bpm: expect.closeTo(140, 0) }]);
    expect(result.musicalTime.meters).toEqual([{ tick: 0, numerator: 4, denominator: 4 }]);
    expect(result.tracks).toHaveLength(1);

    const track = result.tracks[0];
    expect(track.name).toBe('Piano');
    expect(track.notes).toHaveLength(3);
    expect(track.channel).toBe(0);

    // Check note mapping — MIDI serialization introduces precision loss:
    // velocity is stored as 0-127 integer, notes in ticks
    const note = track.notes[0];
    expect(note.midi).toBe(60);
    expect(note.name).toBe('C4');
    expect(note.startBeat).toBe(0);
    expect(note.durationBeats).toBeCloseTo((0.5 * 140) / 60, 2);
    expect(note).not.toHaveProperty('time');
    expect(note.velocity).toBeCloseTo(0.9, 1);

    // To the end of the last note, 2 s at 140 bpm
    expect(track.durationBeats).toBeCloseTo((2 * 140) / 60, 2);
  });

  it('parses multi-track MIDI files', () => {
    const buffer = createTestMidi({
      tracks: [
        {
          name: 'Lead',
          channel: 0,
          notes: [{ midi: 72, time: 0, duration: 1.0 }],
        },
        {
          name: 'Bass',
          channel: 1,
          notes: [{ midi: 36, time: 0, duration: 2.0 }],
        },
      ],
    });

    const result = parseMidiFile(buffer);

    expect(result.tracks).toHaveLength(2);
    expect(result.tracks[0].name).toBe('Lead');
    expect(result.tracks[1].name).toBe('Bass');
    expect(result.durationBeats).toBe(4); // the longest track
  });

  it('filters out tracks with no notes', () => {
    const buffer = createTestMidi({
      tracks: [
        { name: 'Empty', channel: 0, notes: [] },
        {
          name: 'HasNotes',
          channel: 1,
          notes: [{ midi: 60, time: 0, duration: 1.0 }],
        },
      ],
    });

    const result = parseMidiFile(buffer);
    expect(result.tracks).toHaveLength(1);
    expect(result.tracks[0].name).toBe('HasNotes');
  });

  it('flattens multi-track into single track', () => {
    const buffer = createTestMidi({
      name: 'Flattened',
      tracks: [
        {
          name: 'Track1',
          channel: 0,
          notes: [{ midi: 60, time: 0, duration: 0.5 }],
        },
        {
          name: 'Track2',
          channel: 1,
          notes: [{ midi: 72, time: 0.25, duration: 0.5 }],
        },
      ],
    });

    const result = parseMidiFile(buffer, { flatten: true });

    expect(result.tracks).toHaveLength(1);
    expect(result.tracks[0].name).toBe('Flattened');
    expect(result.tracks[0].notes).toHaveLength(2);
    expect(result.tracks[0].notes.map(({ startBeat }) => startBeat)).toEqual([0, 0.5]);
  });

  it('uses defaults for missing metadata', () => {
    const buffer = createTestMidi({
      tracks: [
        {
          channel: 0,
          notes: [{ midi: 60, time: 0, duration: 1.0 }],
        },
      ],
    });

    const result = parseMidiFile(buffer);

    expect(result.name).toBe('');
    // None: 120 bpm in 4/4
    expect(result.musicalTime).toEqual({ ppqn: 480, tempos: [], meters: [] });
  });

  it('handles empty MIDI file with no tracks', () => {
    const buffer = createTestMidi({ tracks: [] });

    const result = parseMidiFile(buffer);

    expect(result.tracks).toHaveLength(0);
    expect(result.durationBeats).toBe(0);
  });

  it('assigns default name for unnamed tracks', () => {
    const buffer = createTestMidi({
      tracks: [
        {
          channel: 3,
          notes: [{ midi: 60, time: 0, duration: 1.0 }],
        },
      ],
    });

    const result = parseMidiFile(buffer);
    // No track name and program 0 → falls back to GM instrument name
    expect(result.tracks[0].name).toBe('Acoustic Grand Piano');
  });

  it('uses GM instrument name for non-default programs', () => {
    const buffer = createTestMidi({
      tracks: [
        {
          name: 'My Track',
          channel: 0,
          instrument: 'electric bass (finger)',
          notes: [{ midi: 36, time: 0, duration: 1.0 }],
        },
      ],
    });

    const result = parseMidiFile(buffer);
    // Non-default program → GM instrument name takes priority, title-cased
    expect(result.tracks[0].name).toBe('Electric Bass (Finger)');
  });

  it('labels percussion tracks as Drums', () => {
    const buffer = createTestMidi({
      tracks: [
        {
          name: 'Percussion',
          channel: 9,
          notes: [{ midi: 42, time: 0, duration: 0.1 }],
        },
      ],
    });

    const result = parseMidiFile(buffer);
    expect(result.tracks[0].name).toBe('Drums');
  });

  it('calculates total duration from all tracks', () => {
    const buffer = createTestMidi({
      tracks: [
        {
          name: 'Short',
          channel: 0,
          notes: [{ midi: 60, time: 0, duration: 1.0 }],
        },
        {
          name: 'Long',
          channel: 1,
          notes: [{ midi: 72, time: 5.0, duration: 3.0 }],
        },
      ],
    });

    const result = parseMidiFile(buffer);
    expect(result.durationBeats).toBe(16); // 5 s + 3 s at 120 bpm
  });

  it('returns zero tracks when flatten is set and the file has no note-bearing tracks', () => {
    const buffer = createTestMidi({
      tracks: [{ name: 'Empty', channel: 0, notes: [] }],
    });

    const result = parseMidiFile(buffer, { flatten: true });

    expect(result.tracks).toHaveLength(0);
    expect(result.durationBeats).toBe(0);
  });

  it('throws a contextual error for non-MIDI data', () => {
    const garbage = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]).buffer;

    expect(() => parseMidiFile(garbage)).toThrowError(/parseMidiFile: invalid or corrupt/);
  });

  it('throws a contextual error for an empty buffer', () => {
    expect(() => parseMidiFile(new ArrayBuffer(0))).toThrowError(
      /parseMidiFile: invalid or corrupt/
    );
  });
});

describe('getEndBeat', () => {
  it('returns 0 for an empty note array', () => {
    expect(getEndBeat([])).toBe(0);
  });

  it('computes the max end time without crashing on very large note arrays', () => {
    // Spreading an array into Math.max() puts every element on the call
    // stack; ~130k arguments overflows it (RangeError). Dense MIDI files
    // (black MIDI, long captures) genuinely reach this size.
    const count = 200_000;
    const notes: MidiNoteData[] = Array.from({ length: count }, (_, i) => ({
      midi: 60,
      name: 'C4',
      startBeat: i * 0.01,
      durationBeats: 0.05,
      velocity: 0.8,
      channel: 0,
    }));

    const expected = (count - 1) * 0.01 + 0.05;
    expect(getEndBeat(notes)).toBeCloseTo(expected, 6);
  });
});

describe('parseMidiUrl', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** A fetch that never answers; it rejects with its signal's reason when aborted, as fetch does. */
  const stubHangingFetch = () => {
    const seen: AbortSignal[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        const signal = init.signal as AbortSignal;
        seen.push(signal);
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        });
      })
    );
    return seen;
  };

  it('fetches and parses a MIDI file with the parse options', async () => {
    const twoTracks = createTestMidi({
      name: 'Fetched Song',
      tracks: [
        { name: 'Piano', channel: 0, notes: [{ midi: 60, time: 0, duration: 1.0 }] },
        { name: 'Bass', channel: 1, notes: [{ midi: 36, time: 0.5, duration: 1.0 }] },
      ],
    });
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(twoTracks));
    vi.stubGlobal('fetch', fetchMock);
    const flat = await parseMidiUrl('https://example.com/song.mid', { flatten: true });
    expect(flat.name).toBe('Fetched Song');
    expect(flat.tracks).toHaveLength(1);
    expect(flat.tracks[0].notes).toHaveLength(2);
    expect(fetchMock.mock.calls[0][0]).toBe('https://example.com/song.mid');
    const split = await parseMidiUrl('https://example.com/song.mid');
    expect(split.tracks).toHaveLength(2);
  });

  it('takes the signal in its options: an abort rejects with the reason and cancels the fetch', async () => {
    const seen = stubHangingFetch();
    const controller = new AbortController();
    const reason = new DOMException('stop', 'AbortError');
    const pending = parseMidiUrl('/song.mid', { signal: controller.signal });
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
    expect(seen[0].aborted).toBe(true);
  });

  it('a fetch that receives no data fails with a TimeoutError after 30 seconds by default', async () => {
    vi.useFakeTimers();
    stubHangingFetch();
    let error: unknown;
    parseMidiUrl('https://example.com/song.mid?token=SECRET').catch((e: unknown) => (error = e));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(error).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(error).toMatchObject({
      name: 'TimeoutError',
      message: 'No data arrived from https://example.com/song.mid for 30 s',
    });
  });

  it('uses the stallTimeout it is given; Infinity waits for ever', async () => {
    vi.useFakeTimers();
    stubHangingFetch();
    const errors: unknown[] = [];
    parseMidiUrl('/a.mid', { stallTimeout: 250 }).catch((e: unknown) => errors.push(e));
    parseMidiUrl('/b.mid', { stallTimeout: Infinity }).catch((e: unknown) => errors.push(e));
    await vi.advanceTimersByTimeAsync(250);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    expect(errors).toHaveLength(1);
  });

  it('a response that is not ok names the status, and the URL without its query or credentials', async () => {
    // statusText is frequently empty on HTTP/2: the status code is in the message.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404 }))
    );
    await expect(
      parseMidiUrl('https://alice:pw@example.com/missing.mid?token=SECRET')
    ).rejects.toThrowError(/^Failed to fetch https:\/\/example\.com\/missing\.mid: 404$/);
  });

  /** parseMidiUrl as plain JavaScript may call it. */
  const callLoosely = parseMidiUrl as unknown as (
    url: string,
    ...rest: unknown[]
  ) => Promise<{ tracks: unknown[] }>;

  it.each([
    ['an AbortSignal', () => new AbortController().signal],
    // A signal from another realm (an iframe) fails instanceof: it is told by its shape.
    ['an object shaped like a signal', () => ({ aborted: false, addEventListener() {} })],
  ])(
    'a signal in the options place (%s) rejects with a TypeError that names the new shape, before fetching',
    async (_name, signal) => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      const error = await callLoosely('/song.mid', signal()).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TypeError);
      expect((error as Error).message).toMatch(/parseMidiUrl\(url, \{ signal \}\)/);
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );

  it('a third argument is ignored: the old @dawcore/components call parseMidiUrl(url, undefined, signal) loads', async () => {
    const bytes = createTestMidi({
      tracks: [{ name: 'Piano', channel: 0, notes: [{ midi: 60, time: 0, duration: 1 }] }],
    });
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(bytes));
    vi.stubGlobal('fetch', fetchMock);
    const parsed = await callLoosely('/song.mid', undefined, new AbortController().signal);
    expect(parsed.tracks).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('null options are options not given', async () => {
    const bytes = createTestMidi({
      tracks: [{ name: 'Piano', channel: 0, notes: [{ midi: 60, time: 0, duration: 1 }] }],
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(bytes))
    );
    const parsed = await callLoosely('/song.mid', null);
    expect(parsed.tracks).toHaveLength(1);
  });

  it('propagates fetch abort rejections unchanged', async () => {
    const abortError = new DOMException('The operation was aborted.', 'AbortError');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abortError));

    await expect(parseMidiUrl('https://example.com/song.mid')).rejects.toBe(abortError);
  });
});
