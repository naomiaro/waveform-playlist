import { describe, it, expect, vi, afterEach } from 'vitest';
import { Midi } from '@tonejs/midi';
import { createArrangement } from '@waveform-playlist/engine';
import { loadMidiTracks } from '../src/loadMidiTracks';

/** A fresh ArrayBuffer: `.buffer` of a Uint8Array is ArrayBufferLike (TS2345). */
function twoTrackBytes(): Uint8Array<ArrayBuffer> {
  const midi = new Midi();
  midi.header.setTempo(120);
  const lead = midi.addTrack();
  lead.name = 'Lead';
  lead.channel = 0;
  lead.addNote({ midi: 72, time: 0, duration: 1 });
  lead.addNote({ midi: 74, time: 1, duration: 1.5 });
  const bass = midi.addTrack();
  bass.name = 'Bass';
  bass.channel = 1;
  bass.addNote({ midi: 36, time: 0, duration: 2 });
  const bytes = midi.toArray();
  const copy = new Uint8Array(new ArrayBuffer(bytes.length));
  copy.set(bytes);
  return copy;
}

function midiBlob(): Blob {
  return new Blob([twoTrackBytes()], { type: 'audio/midi' });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadMidiTracks', () => {
  it('a multi-track file gives one track per MIDI track with ids from this call', async () => {
    const first = await loadMidiTracks(midiBlob());
    const second = await loadMidiTracks(midiBlob());

    expect(first).toHaveLength(2);
    expect(first.map((t) => t.name)).toEqual(['Lead', 'Bass']);
    expect(first.every((t) => t.kind === 'midi')).toBe(true);
    const ids = [...first, ...second].flatMap((t) => [t.id, ...t.clips.map((c) => c.id)]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('flatten gives one track', async () => {
    const tracks = await loadMidiTracks(midiBlob(), { flatten: true });
    expect(tracks).toHaveLength(1);
    expect(tracks[0].clips[0].midiNotes).toHaveLength(3);
  });

  it('name names the track and its clip when the file gives one track', async () => {
    const midi = new Midi();
    const only = midi.addTrack();
    only.name = 'Original';
    only.addNote({ midi: 60, time: 0, duration: 1 });
    const bytes = midi.toArray();
    const copy = new Uint8Array(new ArrayBuffer(bytes.length));
    copy.set(bytes);
    const blob = new Blob([copy]);
    const [track, ...rest] = await loadMidiTracks(blob, {
      name: 'Renamed',
    });
    expect(rest).toHaveLength(0);
    expect(track.name).toBe('Renamed');
    expect(track.clips[0].name).toBe('Renamed');
  });

  it('name is ignored when the file gives several tracks: each keeps its MIDI name', async () => {
    const tracks = await loadMidiTracks(midiBlob(), { name: 'Renamed' });
    expect(tracks.map((t) => t.name)).toEqual(['Lead', 'Bass']);
    expect(tracks.map((t) => t.clips[0].name)).toEqual(['Lead', 'Bass']);
  });

  it('name with flatten names the single track and its clip', async () => {
    const [track, ...rest] = await loadMidiTracks(midiBlob(), {
      flatten: true,
      name: 'Merged',
    });
    expect(rest).toHaveLength(0);
    expect(track.name).toBe('Merged');
    expect(track.clips[0].name).toBe('Merged');
  });

  it('start and duration are stored in seconds, with no sample rate', async () => {
    const [track] = await loadMidiTracks(midiBlob(), {
      flatten: true,
      start: 2,
      duration: 10,
    });
    expect(track.clips[0].start).toBe(2);
    expect(track.clips[0].duration).toBe(10);
    expect(track.clips[0]).not.toHaveProperty('sampleRate');
  });

  it('each clip is a MIDI clip whose source covers all its notes, whatever part it plays', async () => {
    const [lead, bass] = await loadMidiTracks(midiBlob(), { duration: 0.5 });
    for (const [track, length] of [[lead, 2.5] as const, [bass, 2] as const]) {
      const [clip] = track.clips;
      expect(clip.duration).toBe(0.5);
      expect(clip.sourceDuration).toBe(length);
      expect('gain' in clip).toBe(false);
    }
  });

  it('a clip is as long as its notes, also under the 1 s its source has at least', async () => {
    const midi = new Midi();
    midi.addTrack().addNote({ midi: 60, time: 0, duration: 0.5 });
    const bytes = midi.toArray();
    const copy = new Uint8Array(new ArrayBuffer(bytes.length));
    copy.set(bytes);
    const [track] = await loadMidiTracks(new Blob([copy]));
    expect(track.clips[0].duration).toBeCloseTo(0.5, 6);
    expect(track.clips[0].sourceDuration).toBe(1);
  });

  it('a Blob is read, a string is fetched', async () => {
    const fetchMock = vi.fn(async (_url: string) => new Response(twoTrackBytes(), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const fromBlob = await loadMidiTracks(midiBlob());
    expect(fetchMock).not.toHaveBeenCalled();

    const fromUrl = await loadMidiTracks('/song.mid');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/song.mid');
    expect(fromUrl.map((t) => t.name)).toEqual(fromBlob.map((t) => t.name));
  });

  it('an abort before the parse rejects with an AbortError', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(loadMidiTracks(midiBlob(), { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
  });

  it('an abort while the Blob is being read rejects and returns nothing', async () => {
    const controller = new AbortController();
    const pending = loadMidiTracks(midiBlob(), {
      signal: controller.signal,
    });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('an abort while a Blob is being read rejects before the bytes are parsed', async () => {
    // Bytes that are not MIDI: parsing them first would reject with the parser's error.
    const notMidi = new Blob([new Uint8Array([1, 2, 3, 4])]);
    await expect(loadMidiTracks(notMidi)).rejects.not.toMatchObject({
      name: 'AbortError',
    });
    const controller = new AbortController();
    const pending = loadMidiTracks(notMidi, {
      signal: controller.signal,
    });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('a string source aborted after its bytes were fetched and parsed rejects', async () => {
    const controller = new AbortController();
    // A fetch that does not follow the signal: the body arrives although the
    // abort lands while it is read (a response with no body stream is read
    // with arrayBuffer()).
    const fetchMock = vi.fn(async (_url: string) => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      body: null,
      arrayBuffer: async () => {
        controller.abort();
        return twoTrackBytes();
      },
    }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(loadMidiTracks('/song.mid', { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a string source that receives no data fails after 30 seconds, or its stallTimeout (#1074)', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            const signal = init.signal as AbortSignal;
            signal.addEventListener('abort', () => reject(signal.reason));
          })
      )
    );
    try {
      const errors: unknown[] = [];
      loadMidiTracks('/song.mid').catch((e: unknown) => errors.push(e));
      loadMidiTracks('/other.mid', { stallTimeout: 100 }).catch((e: unknown) => errors.push(e));
      await vi.advanceTimersByTimeAsync(100);
      expect(errors).toEqual([expect.objectContaining({ name: 'TimeoutError' })]);
      await vi.advanceTimersByTimeAsync(29_900);
      expect(errors).toHaveLength(2);
      expect(errors[1]).toMatchObject({
        name: 'TimeoutError',
        message: 'No data arrived from /song.mid for 30 s',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('an aborted signal starts no fetch', async () => {
    const fetchMock = vi.fn(async (_url: string) => new Response(twoTrackBytes(), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    controller.abort();
    await expect(loadMidiTracks('/song.mid', { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('the signal reaches the fetch, and an abort during it rejects with the signal reason', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        })
    );
    vi.stubGlobal('fetch', fetchMock);
    const pending = loadMidiTracks('/song.mid', {
      signal: controller.signal,
    });
    // The fetch gets a signal of its own that follows the caller's (the stall limit can abort it too).
    await Promise.resolve();
    const fetchSignal = fetchMock.mock.calls[0][1]?.signal as AbortSignal;
    expect(fetchSignal.aborted).toBe(false);
    controller.abort();
    await expect(pending).rejects.toBe(controller.signal.reason);
    expect(fetchSignal.aborted).toBe(true);
    expect(fetchSignal.reason).toBe(controller.signal.reason);
  });

  describe('numbers that cannot place a clip reject before anything is fetched or read', () => {
    const bad: Array<[string, Record<string, unknown>, ErrorConstructor, RegExp]> = [
      ['start: -1', { start: -1 }, RangeError, /loadMidiTracks: start must be >= 0, got -1$/],
      ['start: NaN', { start: NaN }, TypeError, /loadMidiTracks: start must be a finite number/],
      [
        "start: '2'",
        { start: '2' },
        TypeError,
        /loadMidiTracks: start must be a finite number >= 0, got the string "2"$/,
      ],
      ['duration: 0', { duration: 0 }, RangeError, /loadMidiTracks: duration must be > 0, got 0$/],
      ['duration: -1', { duration: -1 }, RangeError, /loadMidiTracks: duration must be > 0/],
      [
        'duration: Infinity',
        { duration: Infinity },
        TypeError,
        /loadMidiTracks: duration must be a positive finite number, got Infinity$/,
      ],
    ];

    it.each(bad)('%s', async (_label, options, errorClass, message) => {
      const fetchMock = vi.fn(async (_url: string) => new Response(twoTrackBytes()));
      vi.stubGlobal('fetch', fetchMock);
      const blob = midiBlob();
      const read = vi.spyOn(blob, 'arrayBuffer');
      const all = options as never;

      // A rejection, not a throw: the call itself returns a promise.
      const fromUrl = loadMidiTracks('/song.mid', all);
      const fromBlob = loadMidiTracks(blob, all);
      for (const pending of [fromUrl, fromBlob]) {
        const error: unknown = await pending.catch((e) => e);
        expect(error).toBeInstanceOf(errorClass);
        expect((error as Error).message).toMatch(message);
        expect((error as Error).message.startsWith('[waveform-playlist] ')).toBe(true);
      }
      expect(fetchMock).not.toHaveBeenCalled();
      expect(read).not.toHaveBeenCalled();
    });

    it.each([
      ['0', 0, RangeError],
      ['NaN', NaN, TypeError],
      ["'5'", '5', TypeError],
    ] as Array<[string, unknown, ErrorConstructor]>)(
      'stallTimeout: %s, for a URL and for a Blob',
      async (_label, stallTimeout, errorClass) => {
        const fetchMock = vi.fn(async (_url: string) => new Response(twoTrackBytes()));
        vi.stubGlobal('fetch', fetchMock);
        const blob = midiBlob();
        const read = vi.spyOn(blob, 'arrayBuffer');
        const options = { stallTimeout } as never;
        for (const src of ['/song.mid', blob]) {
          const error: unknown = await loadMidiTracks(src, options).catch((e) => e);
          expect(error).toBeInstanceOf(errorClass);
          expect((error as Error).message).toMatch(/stallTimeout/);
        }
        expect(fetchMock).not.toHaveBeenCalled();
        expect(read).not.toHaveBeenCalled();
      }
    );

    it.each([
      ['an AbortSignal', () => new AbortController().signal],
      ['an object shaped like a signal', () => ({ aborted: false, addEventListener() {} })],
    ])("a signal in the options' place (%s) rejects with a TypeError", async (_label, signal) => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      const error: unknown = await loadMidiTracks('/song.mid', signal() as never).catch((e) => e);
      expect(error).toBeInstanceOf(TypeError);
      expect((error as Error).message).toContain(
        'loadMidiTracks(src, { signal }), not loadMidiTracks(src, signal)'
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('null options are options not given', async () => {
      const tracks = await loadMidiTracks(midiBlob(), null as never);
      expect(tracks).toHaveLength(2);
    });

    it('a bad number is reported before an aborted signal', async () => {
      const controller = new AbortController();
      controller.abort();
      await expect(
        loadMidiTracks(midiBlob(), { start: -1, signal: controller.signal })
      ).rejects.toBeInstanceOf(RangeError);
    });

    it('null is a start or a duration that was not given', async () => {
      const [track] = await loadMidiTracks(midiBlob(), {
        flatten: true,
        start: null,
        duration: null,
      } as never);
      expect(track.clips[0].start).toBe(0);
      expect(track.clips[0].duration).toBe(2.5);
    });

    it('a start of 0 and a fraction of a second are accepted', async () => {
      const [track] = await loadMidiTracks(midiBlob(), {
        flatten: true,
        start: 0,
        duration: 0.5,
      });
      expect(track.clips[0].start).toBe(0);
      expect(track.clips[0].duration).toBe(0.5);
    });
  });

  it('the result passes createArrangement({ tracks }) without throwing', async () => {
    const tracks = await loadMidiTracks(midiBlob());
    expect(() => createArrangement({ tracks })).not.toThrow();
  });
});
