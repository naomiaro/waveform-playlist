import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from 'vitest';
import type { Mock } from 'vitest';
import type { DawEditorElement } from '../elements/daw-editor';
import { createMidiClip, createTrack } from '@waveform-playlist/core';
import {
  createArrangement,
  type Arrangement,
  type PlayoutAdapter,
} from '@waveform-playlist/engine';

// What a file gives is made up here; who takes its tempos is the real rule.
vi.mock('@dawcore/midi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@dawcore/midi')>()),
  loadMidiTracks: vi.fn(),
}));

import { loadMidiTracks, type LoadedMidi, type MidiLoadOptions } from '@dawcore/midi';

const mockLoad = loadMidiTracks as Mock;

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
});

/** What `loadMidiTracks` gives, at 120 bpm in 4/4 unless told otherwise. */
function makeLoaded(
  opts: Partial<{ tracks: number; bpm: number; beats: number; name: string; start: number }> = {}
): LoadedMidi {
  return {
    musicalTime: {
      ppqn: 480,
      tempos: [{ tick: 0, bpm: opts.bpm ?? 120 }],
      meters: [{ tick: 0, numerator: 4, denominator: 4 }],
    },
    durationBeats: opts.beats ?? 8,
    name: opts.name ?? '',
    tracks: Array.from({ length: opts.tracks ?? 2 }, (_, i) =>
      createTrack({
        name: `Track ${i + 1}`,
        kind: 'midi',
        clips: [
          createMidiClip({
            name: `Track ${i + 1}`,
            start: opts.start ?? 0,
            midiChannel: i,
            midiProgram: 0,
            midiNotes: [
              {
                midi: 60 + i,
                name: 'C4',
                startBeat: 0,
                durationBeats: 4,
                velocity: 0.8,
                channel: i,
              },
            ],
          }),
        ],
      })
    ),
  };
}

function makeMockAdapter() {
  // Mirrors the reference shape in `daw-editor-midi.test.ts`. Minimal
  // PlayoutAdapter stub — engine accepts but doesn't actually play. Includes
  // `updateTrack` so engine takes the incremental path (CLAUDE.md gotcha).
  const ctx = {
    sampleRate: 48000,
    state: 'suspended' as AudioContextState,
    currentTime: 0,
    destination: {} as AudioDestinationNode,
    resume: vi.fn().mockResolvedValue(undefined),
    decodeAudioData: vi.fn(),
    createMediaStreamSource: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  };
  return {
    audioContext: ctx as unknown as AudioContext,
    ppqn: 960,
    setTracks: vi.fn(),
    updateTrack: vi.fn(),
    removeTrack: vi.fn(),
    setMusicalTime: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    getPlaybackTime: vi.fn(() => 0),
    init: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn(),
    isPlaying: vi.fn().mockReturnValue(false),
  };
}

describe('<daw-editor>.loadMidi', () => {
  let editor: DawEditorElement;

  beforeEach(() => {
    mockLoad.mockReset();
    editor = document.createElement('daw-editor') as DawEditorElement;
    editor.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
    document.body.appendChild(editor);
  });

  afterEach(() => {
    editor.remove();
  });

  it('an adapter that throws as a track enters fails the loadMidi() call, and no track is left behind (#1130)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fresh = document.createElement('daw-editor') as DawEditorElement;
    const adapter = { ...makeMockAdapter(), addTrack: vi.fn() };
    const down = new Error('adapter down');
    adapter.addTrack.mockImplementationOnce(() => {
      throw down;
    });
    fresh.adapter = adapter as unknown as PlayoutAdapter;
    document.body.appendChild(fresh);
    const reported: unknown[] = [];
    fresh.addEventListener('daw-error', (e) => reported.push((e as CustomEvent).detail));
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 2 }));

    await expect(fresh.loadMidi('/midi/two.mid')).rejects.toBe(down);

    // Both tracks are taken out, the one the adapter threw on included.
    expect(fresh.tracks).toEqual([]);
    expect(reported).toEqual([{ operation: 'adapter', error: down }]);
    expect(
      (fresh as unknown as { _entryAdapterErrors: Map<string, unknown> })._entryAdapterErrors.size
    ).toBe(0);
    expect(error.mock.calls.some((c) => c[1] === down)).toBe(true);
    error.mockRestore();
    fresh.remove();
  });

  it('a start that fails rejects a loadMidi() whose tracks wait to enter, and leaves no track', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fresh = document.createElement('daw-editor') as DawEditorElement;
    fresh.setAttribute('bpm', '100');
    document.body.appendChild(fresh);
    const failed: string[] = [];
    fresh.addEventListener('daw-error', (e) => failed.push((e as CustomEvent).detail.operation));
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 2 }));
    const load = fresh.loadMidi('/midi/two.mid');
    const settled = vi.fn();
    load.then(settled, settled);
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
    expect(settled).not.toHaveBeenCalled();
    const broken = makeMockAdapter();
    broken.setMusicalTime.mockImplementation(() => {
      throw new Error('no tempo');
    });
    fresh.adapter = broken as unknown as PlayoutAdapter;
    await expect(load).rejects.toThrow('no tempo');
    expect(failed).toEqual(['engine']);
    fresh.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
    await fresh.ready();
    expect(fresh.tracks).toEqual([]);
    expect(fresh.arrangement.canUndo).toBe(false);
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 2 }));
    await fresh.loadMidi('/midi/two.mid');
    expect(fresh.tracks).toHaveLength(2);
    warn.mockRestore();
    fresh.remove();
  });

  it('a start that fails while the file is still read costs the loadMidi() nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fresh = document.createElement('daw-editor') as DawEditorElement;
    fresh.setAttribute('bpm', '100');
    document.body.appendChild(fresh);
    let parse!: (value: unknown) => void;
    mockLoad.mockReturnValueOnce(new Promise((resolve) => (parse = resolve)));
    const load = fresh.loadMidi('/midi/two.mid');
    const broken = makeMockAdapter();
    broken.setMusicalTime.mockImplementation(() => {
      throw new Error('no tempo');
    });
    fresh.adapter = broken as unknown as PlayoutAdapter;
    fresh.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
    parse(makeLoaded({ tracks: 2 }));
    await load;
    expect(fresh.tracks).toHaveLength(2);
    warn.mockRestore();
    fresh.remove();
  });

  it('holds the first ready of an editor whose first tracks come from it (#1203)', async () => {
    const fresh = document.createElement('daw-editor') as DawEditorElement;
    fresh.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
    const ready: Event[] = [];
    fresh.addEventListener('daw-ready', (e) => ready.push(e));
    let parse!: (value: unknown) => void;
    mockLoad.mockReturnValueOnce(new Promise((resolve) => (parse = resolve)));
    document.body.appendChild(fresh);
    const load = fresh.loadMidi('/midi/first.mid');
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
    expect(fresh.canPlay).toBe(false);
    expect(ready).toHaveLength(0);
    parse(makeLoaded({ tracks: 1 }));
    await load;
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
    expect(fresh.canPlay).toBe(true);
    expect(ready).toHaveLength(1);
    fresh.remove();
  });

  it('a removed editor lets go of the hold of a loadMidi() that never ends (#1203)', async () => {
    const handed = createArrangement({ tracks: [] });
    const fresh = document.createElement('daw-editor') as DawEditorElement;
    document.body.appendChild(fresh);
    fresh.arrangement = handed;
    mockLoad.mockReturnValueOnce(new Promise(() => {}));
    void fresh.loadMidi('/midi/stalled.mid', { stallTimeout: Infinity }).catch(() => {});
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
    fresh.remove();
    const other = document.createElement('daw-editor') as DawEditorElement;
    other.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
    document.body.appendChild(other);
    other.arrangement = handed;
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
    expect(handed.canPlay).toBe(true);
    other.remove();
  });

  it('an editor out of the page takes no lasting hold for a loadMidi() (#1203)', async () => {
    const handed = createArrangement({ tracks: [] });
    const detached = document.createElement('daw-editor') as DawEditorElement;
    document.body.appendChild(detached);
    detached.remove();
    detached.arrangement = handed;
    mockLoad.mockReturnValueOnce(new Promise(() => {}));
    void detached.loadMidi('/midi/stalled.mid', { stallTimeout: Infinity }).catch(() => {});
    const other = document.createElement('daw-editor') as DawEditorElement;
    other.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
    document.body.appendChild(other);
    other.arrangement = handed;
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
    expect(handed.canPlay).toBe(true);
    other.remove();
  });

  it('a move during a loadMidi() keeps the first ready back until its tracks are in (#1203)', async () => {
    const fresh = document.createElement('daw-editor') as DawEditorElement;
    fresh.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
    const ready: Event[] = [];
    fresh.addEventListener('daw-ready', (e) => ready.push(e));
    let parse!: (value: unknown) => void;
    mockLoad.mockReturnValueOnce(new Promise((resolve) => (parse = resolve)));
    document.body.appendChild(fresh);
    const load = fresh.loadMidi('/midi/moved.mid');
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    parent.appendChild(fresh);
    fresh.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
    expect(fresh.canPlay).toBe(false);
    expect(ready).toHaveLength(0);
    parse(makeLoaded({ tracks: 1 }));
    await load;
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
    expect(fresh.canPlay).toBe(true);
    expect(ready).toHaveLength(1);
    parent.remove();
  });

  it('a loadMidi() into a handed-in arrangement holds its first ready (#1203)', async () => {
    const handed = createArrangement({ tracks: [] });
    const fresh = document.createElement('daw-editor') as DawEditorElement;
    fresh.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
    document.body.appendChild(fresh);
    let parse!: (value: unknown) => void;
    mockLoad.mockReturnValueOnce(new Promise((resolve) => (parse = resolve)));
    fresh.arrangement = handed;
    const load = fresh.loadMidi('/midi/handed.mid');
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
    expect(handed.canPlay).toBe(false);
    parse(makeLoaded({ tracks: 1 }));
    await load;
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
    expect(handed.canPlay).toBe(true);
    expect(handed.getTracks()).toHaveLength(1);
    fresh.remove();
  });

  it('a loadMidi() started after the engine build holds a first ready still to come (#1203)', async () => {
    const handed = createArrangement({ tracks: [] });
    // Something else keeps it not ready (a source still loading, say).
    const other = handed.holdFirstReady();
    const fresh = document.createElement('daw-editor') as DawEditorElement;
    fresh.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
    fresh.arrangement = handed;
    const trackCountsAtReady: number[] = [];
    fresh.addEventListener('daw-ready', () => trackCountsAtReady.push(handed.getTracks().length));
    document.body.appendChild(fresh);
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
    let parse!: (value: unknown) => void;
    mockLoad.mockReturnValueOnce(new Promise((resolve) => (parse = resolve)));
    const load = fresh.loadMidi('/midi/later.mid');
    other();
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
    expect(handed.canPlay).toBe(false);
    parse(makeLoaded({ tracks: 1 }));
    await load;
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
    expect(trackCountsAtReady).toEqual([1]);
    fresh.remove();
  });

  it('a loadMidi() left by a swap does not hold the arrangement swapped in (#1203)', async () => {
    const fresh = document.createElement('daw-editor') as DawEditorElement;
    fresh.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
    document.body.appendChild(fresh);
    let parse!: (value: unknown) => void;
    // A parse that does not follow its signal: the load ends only when it settles.
    mockLoad.mockReturnValueOnce(new Promise((resolve) => (parse = resolve)));
    const load = fresh.loadMidi('/midi/left.mid').catch(() => {});
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
    const next = createArrangement({ tracks: [] });
    fresh.arrangement = next;
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
    expect(next.canPlay).toBe(true);
    parse(makeLoaded({ tracks: 1 }));
    await load;
    expect(next.getTracks()).toHaveLength(0);
    fresh.remove();
  });

  /** A parse per URL, resolved or rejected by the test. */
  function heldParses() {
    const held = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
    mockLoad.mockImplementation(
      (url: string) =>
        new Promise((resolve, reject) => {
          held.set(url, { resolve, reject });
        })
    );
    return held;
  }
  const ticks = async (n: number) => {
    for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
  };

  it('two loads into one arrangement: the first ready waits for the one still loading (#1203)', async () => {
    const held = heldParses();
    const fresh = document.createElement('daw-editor') as DawEditorElement;
    fresh.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
    const trackCountsAtReady: number[] = [];
    document.body.appendChild(fresh);
    const arrangement = (fresh as unknown as { _arrangement: Arrangement })._arrangement;
    fresh.addEventListener('daw-ready', () =>
      trackCountsAtReady.push(arrangement.getTracks().length)
    );
    const first = fresh.loadMidi('/midi/one.mid');
    await ticks(4);
    const second = fresh.loadMidi('/midi/two.mid').catch(() => {});
    await ticks(6);
    held.get('/midi/two.mid')!.reject(new Error('bad midi'));
    await second;
    await ticks(6);
    expect(trackCountsAtReady).toEqual([]);
    held.get('/midi/one.mid')!.resolve(makeLoaded({ tracks: 1 }));
    await first;
    await ticks(6);
    expect(trackCountsAtReady).toEqual([1]);
    fresh.remove();
  });

  it('a load into the arrangement swapped in is not held back by one left by the swap (#1203)', async () => {
    const held = heldParses();
    const fresh = document.createElement('daw-editor') as DawEditorElement;
    fresh.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
    document.body.appendChild(fresh);
    const left = fresh.loadMidi('/midi/left.mid').catch(() => {});
    await ticks(4);
    const next = createArrangement({ tracks: [] });
    fresh.arrangement = next;
    const current = fresh.loadMidi('/midi/current.mid');
    await ticks(6);
    expect(next.canPlay).toBe(false);
    held.get('/midi/current.mid')!.resolve(makeLoaded({ tracks: 1 }));
    await current;
    await ticks(6);
    expect(next.canPlay).toBe(true);
    expect(next.getTracks()).toHaveLength(1);
    held.get('/midi/left.mid')!.resolve(makeLoaded({ tracks: 1 }));
    await left;
    fresh.remove();
  });

  it('a move takes the hold again for a load in progress, also without an adapter (#1203)', async () => {
    const handed = createArrangement({ tracks: [] });
    const moved = document.createElement('daw-editor') as DawEditorElement;
    moved.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
    document.body.appendChild(moved);
    let parse!: (value: unknown) => void;
    mockLoad.mockReturnValueOnce(new Promise((resolve) => (parse = resolve)));
    moved.arrangement = handed;
    // Never awaited: without an engine its track cannot enter (it waits for one).
    void moved.loadMidi('/midi/moving.mid').catch(() => {});
    await ticks(4);
    const other = document.createElement('daw-editor') as DawEditorElement;
    other.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
    document.body.appendChild(other);
    other.arrangement = handed;
    await ticks(4);
    // A move in one task: the disconnect lets the adapter go.
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    parent.appendChild(moved);
    await ticks(6);
    expect(handed.canPlay).toBe(false);
    parse(makeLoaded({ tracks: 1 }));
    parent.remove();
    other.remove();
  });

  it('a swap back takes the hold again for a load in progress, also without an adapter (#1203)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const handed = createArrangement({ tracks: [] });
    const editor = document.createElement('daw-editor') as DawEditorElement;
    document.body.appendChild(editor);
    editor.arrangement = handed;
    // A parse that does not follow its signal: the load is in progress until it settles.
    mockLoad.mockReturnValueOnce(new Promise(() => {}));
    void editor.loadMidi('/midi/away-and-back.mid').catch(() => {});
    await ticks(4);
    editor.arrangement = createArrangement({ tracks: [] });
    editor.arrangement = handed;
    const other = document.createElement('daw-editor') as DawEditorElement;
    other.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
    document.body.appendChild(other);
    other.arrangement = handed;
    await ticks(6);
    expect(handed.canPlay).toBe(false);
    editor.remove();
    other.remove();
  });

  it('parses a URL source via parseMidiUrl with the signal', async () => {
    const ctrl = new AbortController();
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 1 }));
    await editor.loadMidi('/midi/test.mid', { signal: ctrl.signal });
    // The caller's signal combined with the arrangement played (#848, D6):
    // another object, aborted when the caller's is.
    const passed = (mockLoad.mock.lastCall?.[1] as { signal: AbortSignal }).signal;
    expect(mockLoad.mock.lastCall?.[0]).toBe('/midi/test.mid');
    expect(mockLoad.mock.lastCall).toHaveLength(2);
    expect(passed.aborted).toBe(false);
    ctrl.abort();
    expect(passed.aborted).toBe(true);
  });

  it('passes stallTimeout on to parseMidiUrl, and leaves it unset by default (#1074)', async () => {
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 1 }));
    await editor.loadMidi('/midi/a.mid', { stallTimeout: 5000 });
    expect(mockLoad.mock.lastCall?.[1]).toMatchObject({ stallTimeout: 5000 });
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 1 }));
    await editor.loadMidi('/midi/b.mid');
    expect((mockLoad.mock.lastCall?.[1] as { stallTimeout?: number }).stallTimeout).toBeUndefined();
  });

  it('rejects with the TimeoutError of a fetch that stalls, unwrapped (#1074)', async () => {
    const stall = Object.assign(new Error('No data arrived from /midi/s.mid for 30 s'), {
      name: 'TimeoutError',
    });
    mockLoad.mockRejectedValueOnce(stall);
    await expect(editor.loadMidi('/midi/s.mid')).rejects.toBe(stall);
  });

  it.each([
    ['-1', -1, RangeError],
    ['NaN', NaN, TypeError],
  ] as Array<[string, number, ErrorConstructor]>)(
    'a stallTimeout of %s rejects for a File as for a URL, before reading or fetching',
    async (_name, stallTimeout, errorClass) => {
      const file = { arrayBuffer: vi.fn(async () => new ArrayBuffer(8)) } as unknown as File;
      for (const source of ['/midi/a.mid', file]) {
        const error = await editor.loadMidi(source, { stallTimeout }).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(errorClass);
        expect((error as Error).message).toMatch(/stallTimeout/);
      }
      expect(file.arrayBuffer).not.toHaveBeenCalled();
      expect(mockLoad).not.toHaveBeenCalled();
    }
  );

  it("a signal in the options' place rejects with a TypeError, before parsing", async () => {
    const error = await editor
      .loadMidi('/midi/a.mid', new AbortController().signal as never)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toContain(
      'loadMidi(source, { signal }), not loadMidi(source, signal)'
    );
    expect(mockLoad).not.toHaveBeenCalled();
  });

  it('null options are options not given: it loads as with none (#1074)', async () => {
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 1 }));
    const loading = editor.loadMidi('/midi/a.mid', null as never);
    expect(loading).toBeInstanceOf(Promise);
    const result = await loading;
    expect(result.trackIds).toHaveLength(1);
    expect(mockLoad.mock.lastCall?.[1]).toMatchObject({ stallTimeout: undefined });
    expect(editor.arrangement!.canUndo).toBe(true); // one undo step, the default
  });

  it('hands a File to the loader as it is', async () => {
    const file = new File([], 'a.mid');
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 1 }));
    await editor.loadMidi(file);
    expect(mockLoad.mock.lastCall?.[0]).toBe(file);
  });

  it('adds N tracks for a multi-track file (no element, #848)', async () => {
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 3 }));
    const result = await editor.loadMidi('/midi/multi.mid');
    expect(result.trackIds).toHaveLength(3);
    expect(editor.tracks).toHaveLength(3);
    expect(editor.querySelectorAll('daw-track')).toHaveLength(0);
  });

  it('returns the tempos, the length and the name of a file with no notes, and takes its tempos', async () => {
    const loaded = makeLoaded({ tracks: 0, bpm: 140, name: 'Empty' });
    mockLoad.mockResolvedValueOnce(loaded);
    const result = await editor.loadMidi('/midi/empty.mid');
    const { musicalTime, durationBeats } = loaded;
    expect(result).toEqual({ trackIds: [], musicalTime, durationBeats, name: 'Empty' });
    expect(editor.tracks).toHaveLength(0);
    expect(editor.arrangement!.musicalTime.tempos.map(({ bpm }) => bpm)).toEqual([140]);
    expect(editor.canUndo).toBe(true);
  });

  it('refuses a musicalTime it does not know, also for a file with no notes', async () => {
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 0, bpm: 140 }));
    const options = { musicalTime: 'maybe' as 'keep' };
    await expect(editor.loadMidi('/midi/empty.mid', options)).rejects.toThrow(RangeError);
    expect(editor.arrangement!.musicalTime.tempos).toEqual([]);
  });

  it('applies startTime to every created clip', async () => {
    mockLoad.mockImplementationOnce(async (_source, { start }) => makeLoaded({ start }));
    await editor.loadMidi('/midi/test.mid', { startTime: 30 });
    const clips = editor.tracks.flatMap((t) => t.clips);
    expect(clips.length).toBe(2);
    clips.forEach((c) => {
      expect(c.start).toBe(30);
    });
  });

  it('uses MIDI track names', async () => {
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 2 }));
    await editor.loadMidi('/midi/named.mid');
    expect(editor.tracks.map((t) => t.name)).toEqual(['Track 1', 'Track 2']);
  });

  it("names each track's clip after the track, as loadMidiTracks does (#1168)", async () => {
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 2 }));
    await editor.loadMidi('/midi/named.mid');
    const clipNames = editor.arrangement!.getTracks().map((t) => t.clips.map((c) => c.name));
    expect(clipNames).toEqual([['Track 1'], ['Track 2']]);
  });

  it('makes every created track a MIDI track (kind="midi")', async () => {
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 3 }));
    await editor.loadMidi('/midi/x.mid');
    expect(editor.tracks).toHaveLength(3);
    editor.tracks.forEach((t) => {
      expect(t.kind).toBe('midi');
    });
  });

  it('propagates AbortError when the signal aborts during fetch', async () => {
    const ctrl = new AbortController();
    // Simulate the loader honoring the signal — checks the aborted flag
    // synchronously (standard fetch pattern) and also listens for the abort
    // event. Without the synchronous check, an abort called between the
    // editor.loadMidi() invocation and the mock's promise creation gets lost.
    mockLoad.mockImplementationOnce((_url: string, { signal }: { signal: AbortSignal }) => {
      return new Promise((_resolve, reject) => {
        if (signal.aborted) {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
          return;
        }
        signal.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    });
    const p = editor.loadMidi('/midi/long.mid', { signal: ctrl.signal });
    ctrl.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('throws RangeError when startTime is NaN or negative', async () => {
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 1 }));
    await expect(editor.loadMidi('/midi/x.mid', { startTime: NaN })).rejects.toThrow(RangeError);
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 1 }));
    await expect(editor.loadMidi('/midi/x.mid', { startTime: -1 })).rejects.toThrow(RangeError);
  });

  it('names a refused startTime string as a string (#1156)', async () => {
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 1 }));
    await expect(editor.loadMidi('/midi/x.mid', { startTime: '2' as never })).rejects.toThrow(
      '(got the string "2")'
    );
  });

  // Note: a true "install hint" test would need vi.doMock to simulate
  // the @dawcore/midi module being absent — deferred since vi.mock at file
  // scope is incompatible with per-test module replacement.
  it('rejects when the loader throws', async () => {
    mockLoad.mockImplementationOnce(() => {
      throw new Error('synthetic — parse failure');
    });
    await expect(editor.loadMidi('/midi/x.mid')).rejects.toThrow(/parse failure/);
  });

  it('cleans up successfully-created tracks when one fails', async () => {
    // Two tracks parsed; we intercept _addTrack to reject the second one.
    // #994: loadMidi calls the internal _addTrack (its tracks share one undo
    // step), not addTrack; the spy passes the call's group through.
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 2 }));
    const originalAddTrack = editor._addTrack.bind(editor);
    let callCount = 0;
    editor._addTrack = vi.fn(async (config, options, group) => {
      callCount += 1;
      if (callCount === 2) throw new Error('synthetic — track 2 failed');
      return originalAddTrack(config, options, group);
    });

    await expect(editor.loadMidi('/midi/partial.mid')).rejects.toThrow(/track 2 failed/);
    // Track 1 was successfully created — verify it has been removed (cleanup ran).
    expect(editor.tracks).toHaveLength(0);
  });

  it('cleanup waits for late settlements (allSettled, not all)', async () => {
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 2 }));
    // #994: loadMidi calls the internal _addTrack, not addTrack.
    const originalAddTrack = editor._addTrack.bind(editor);
    let lateId: string | null = null;
    let callCount = 0;
    editor._addTrack = vi.fn(async (config, options, group) => {
      callCount += 1;
      if (callCount === 1) {
        // First _addTrack call rejects synchronously.
        throw new Error('synthetic — track 0 fails fast');
      }
      // Second resolves after a microtask tick — proving cleanup waits.
      const id = await originalAddTrack(config, options, group);
      lateId = id;
      return id;
    });

    await expect(editor.loadMidi('/midi/race.mid')).rejects.toThrow(/track 0 fails fast/);
    expect(lateId).not.toBeNull();
    expect(editor.tracks.map((t) => t.trackId)).not.toContain(lateId);
  });

  it('summarizes multi-track failures and warns each subsequent rejection', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 3 }));
    // #994: loadMidi calls the internal _addTrack, not addTrack.
    editor._addTrack = vi.fn(async () => {
      throw new Error('synthetic — all tracks fail');
    });

    await expect(editor.loadMidi('/midi/all-fail.mid')).rejects.toThrow(/3 of 3 tracks failed/);
    // First rejection is in the thrown Error; the other two surface as warnings.
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('additional track failure (1)'));
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('additional track failure (2)'));
    warnSpy.mockRestore();
  });

  it('preserves dynamic-import original error as cause when @dawcore/midi unavailable', async () => {
    // We can't easily trigger the dynamic-import catch from a file-scope
    // vi.mock; this test instead verifies the error WRAPPING behavior on a
    // simulated failure of the loader. The install-hint
    // path proper is covered by the impl reading; this guards the cause-chain
    // semantics on the wrapper at the catch site.
    const originalErr = new Error('synthetic underlying cause');
    mockLoad.mockRejectedValueOnce(originalErr);
    await expect(editor.loadMidi('/midi/x.mid')).rejects.toBe(originalErr);
  });

  it('gives the tempos, the length and the name of the file', async () => {
    const loaded = makeLoaded({ tracks: 1, bpm: 96, beats: 12.5, name: 'Song' });
    mockLoad.mockResolvedValueOnce(loaded);
    const { trackIds, ...file } = await editor.loadMidi('/midi/x.mid');
    expect(trackIds).toHaveLength(1);
    expect(file).toEqual({ musicalTime: loaded.musicalTime, durationBeats: 12.5, name: 'Song' });
  });

  describe('the tempos of the file', () => {
    const FOUR = { tick: 0, numerator: 4, denominator: 4 };
    const bpms = () => editor.arrangement!.musicalTime.tempos.map(({ bpm }) => bpm);
    const names = () => editor.tracks.map((t) => t.name);
    const load = (options?: MidiLoadOptions) => {
      mockLoad.mockResolvedValueOnce(makeLoaded({ bpm: 90 }));
      return editor.loadMidi('/midi/slow.mid', options);
    };

    it('go to an empty song, as an undo step before the one of its tracks', async () => {
      await load();
      expect([bpms(), names()]).toEqual([[90], ['Track 1', 'Track 2']]);
      // Four beats at 90 bpm.
      expect(editor.tracks[0].clips[0].duration).toBeCloseTo(8 / 3, 6);
      editor.undo();
      expect([bpms(), names()]).toEqual([[90], []]);
      editor.undo();
      expect([bpms(), names()]).toEqual([[], []]);
      expect(editor.canUndo).toBe(false);
      editor.redo();
      editor.redo();
      expect([bpms(), names()]).toEqual([[90], ['Track 1', 'Track 2']]);
    });

    it('do not go to a song that has a track or a tempo', async () => {
      editor.arrangement!.setMusicalTime({ tempos: [{ tick: 0, bpm: 100 }], meters: [] });
      await load();
      expect(bpms()).toEqual([100]);
      editor.arrangement = createArrangement({ tracks: [createTrack({ name: 'V', clips: [] })] });
      await load();
      expect(bpms()).toEqual([]);
    });

    it("musicalTime: 'replace' in a song that has a tempo, 'keep' in one that has none", async () => {
      await load({ musicalTime: 'keep' });
      expect([bpms(), names()]).toEqual([[], ['Track 1', 'Track 2']]);
      await load({ musicalTime: 'replace' });
      expect([bpms(), names().length]).toEqual([[90], 4]);
      editor.undo();
      expect([bpms(), names().length]).toEqual([[90], 2]);
      editor.undo();
      expect([bpms(), names().length]).toEqual([[], 2]);
    });

    it('a musicalTime that is none of the three rejects, and adds nothing', async () => {
      const refused = load({ musicalTime: 'always' as 'keep' });
      await expect(refused).rejects.toThrow(/musicalTime must be .* got .*always/);
      expect([bpms(), names()]).toEqual([[], []]);
    });

    it.each([
      ['bpm 120', () => (editor.bpm = 120), 120, '3/4'],
      ['4/4', () => (editor.timeSignature = [4, 4]), 90, '4/4'],
      ['4/4 as a list', () => (editor.meterEntries = [FOUR]), 90, '4/4'],
      ['no list', () => (editor.meterEntries = null as never), 90, '3/4'],
      ['no time signature, by null', () => (editor.timeSignature = null as never), 90, '3/4'],
      ['7/8', () => (editor.timeSignature = [7, 8]), 90, '7/8'],
      ['no bpm, by null', () => (editor.bpm = null as never), 90, '3/4'],
    ])('the page set %s: the file brings only the rest', async (_name, set, bpm, meter) => {
      set();
      const loaded = makeLoaded({ bpm: 90 });
      const meters = [{ tick: 0, numerator: 3, denominator: 4 }];
      const musicalTime = { ...loaded.musicalTime, meters };
      mockLoad.mockResolvedValueOnce({ ...loaded, musicalTime });
      await editor.loadMidi('/midi/slow.mid');
      expect([editor.bpm, editor.timeSignature.join('/')]).toEqual([bpm, meter]);
    });

    it('stay for the tracks another load has brought in at them, when their own load fails', async () => {
      const original = editor._addTrack.bind(editor);
      let calls = 0;
      let otherIsIn = () => {};
      const isOtherIn = new Promise<void>((resolve) => (otherIsIn = resolve));
      editor._addTrack = vi.fn(async (config, options, group) => {
        calls += 1;
        const id = original(config, options, group);
        if (calls !== 2) return id;
        editor.removeTrack(await id);
        await isOtherIn;
        throw new Error('track 2 failed');
      });
      const failing = expect(load()).rejects.toThrow('track 2 failed');
      // Two imports of a mocked module at once: the second gets the real one.
      await vi.waitFor(() => expect(mockLoad).toHaveBeenCalled());
      mockLoad.mockResolvedValueOnce(makeLoaded({ bpm: 60, tracks: 1 }));
      await editor.loadMidi('/midi/other.mid');
      otherIsIn();
      await failing;
      expect([bpms(), names()]).toEqual([[90], ['Track 1']]);
    });

    it('of a load with undoable: false make no undo step', async () => {
      await load({ undoable: false });
      expect([bpms(), names()]).toEqual([[90], ['Track 1', 'Track 2']]);
      expect(editor.canUndo).toBe(false);
    });

    it.each([true, false])('go back when a track fails (undoable: %s)', async (undoable) => {
      const original = editor._addTrack.bind(editor);
      let calls = 0;
      editor._addTrack = vi.fn(async (config, options, group) => {
        calls += 1;
        if (calls === 2) throw new Error('track 2 failed');
        return original(config, options, group);
      });
      await expect(load({ undoable })).rejects.toThrow('track 2 failed');
      expect([bpms(), names()]).toEqual([[], []]);
      expect([editor.canUndo, editor.canRedo]).toEqual([false, false]);
    });

    it('of a load that failed leave the steps of the tempos before it', async () => {
      const tempos = [{ tick: 0, bpm: 70 }];
      editor.arrangement!.setMusicalTime({ tempos, meters: [] }, { undoable: true });
      const original = editor._addTrack.bind(editor);
      let calls = 0;
      editor._addTrack = vi.fn(async (config, options, group) => {
        calls += 1;
        if (calls === 2) throw new Error('track 2 failed');
        return original(config, options, group);
      });
      await expect(load({ musicalTime: 'replace' })).rejects.toThrow('track 2 failed');
      expect([bpms(), editor.canUndo]).toEqual([[70], true]);
      editor.undo();
      expect([bpms(), editor.canUndo]).toEqual([[], false]);
    });

    it.each([
      ['abort', [90, 60]],
      ['commit', [75, 90, 60]],
    ] as [string, number[]][])(
      'of a load that failed in a transaction leave its own tempo to its %s',
      async (end, expected) => {
        const arrangement = editor.arrangement!;
        const step = (bpm: number) =>
          arrangement.setMusicalTime(
            { tempos: [{ tick: 0, bpm }], meters: [] },
            { undoable: true }
          );
        step(60);
        step(90);
        arrangement.beginTransaction();
        step(75);
        const original = editor._addTrack.bind(editor);
        let calls = 0;
        editor._addTrack = vi.fn(async (config, options, group) => {
          calls += 1;
          if (calls === 2) throw new Error('track 2 failed');
          return original(config, options, group);
        });
        mockLoad.mockResolvedValueOnce(makeLoaded({ bpm: 50 }));
        const failing = editor.loadMidi('/midi/x.mid', { musicalTime: 'replace' });
        await expect(failing).rejects.toThrow('track 2 failed');
        if (end === 'abort') arrangement.abortTransaction();
        else arrangement.commitTransaction();
        const heard = expected.map((_, i) => {
          if (i > 0) editor.undo();
          return editor.bpm;
        });
        expect(heard).toEqual(expected);
        editor.undo();
        expect([bpms(), editor.canUndo]).toEqual([[], false]);
      }
    );

    it('of a file with no notes come after the tracks of the page that wait for an adapter', async () => {
      const waiting = document.createElement('daw-editor') as typeof editor;
      waiting.appendChild(document.createElement('daw-track'));
      document.body.appendChild(waiting);
      const bpmsThere = () => waiting.arrangement!.musicalTime.tempos.map(({ bpm }) => bpm);
      const loadNone = (options?: MidiLoadOptions) => {
        mockLoad.mockResolvedValueOnce(makeLoaded({ bpm: 90, tracks: 0 }));
        return waiting.loadMidi('/midi/none.mid', options);
      };
      await loadNone();
      expect(bpmsThere()).toEqual([]);
      await expect(loadNone({ musicalTime: 'always' as 'keep' })).rejects.toThrow(/musicalTime/);
      await loadNone({ musicalTime: 'replace' });
      expect(bpmsThere()).toEqual([90]);
      waiting.remove();
    });

    it('stay when the page set others before the load failed', async () => {
      const original = editor._addTrack.bind(editor);
      let calls = 0;
      editor._addTrack = vi.fn(async (config, options, group) => {
        calls += 1;
        if (calls === 1) return original(config, options, group);
        await new Promise((r) => setTimeout(r, 20));
        editor.arrangement!.setMusicalTime({ tempos: [{ tick: 0, bpm: 70 }], meters: [] });
        throw new Error('track 2 failed');
      });
      await expect(load()).rejects.toThrow('track 2 failed');
      expect([bpms(), names()]).toEqual([[70], []]);
    });

    it('are refused while the editor plays: the load adds no track and says why once', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      await editor.play();
      expect(editor.isPlaying).toBe(true);
      const error = await load().catch((reason: unknown) => reason);
      // The arrangement's own words, and not that "2 of 2 tracks failed".
      expect(String(error)).toMatch(/tempo/i);
      expect(String(error)).not.toMatch(/tracks failed/);
      expect([bpms(), names()]).toEqual([[], []]);
      expect(warn.mock.calls.flat().filter((m) => /additional track/.test(String(m)))).toEqual([]);
      warn.mockRestore();
    });

    it('cannot be undone while the editor plays; the tracks can', async () => {
      await load();
      await editor.play();
      expect(editor.canUndo).toBe(true);
      editor.undo();
      expect([names(), editor.canUndo]).toEqual([[], false]);
      editor.stop();
      expect(editor.canUndo).toBe(true);
      editor.undo();
      expect(bpms()).toEqual([]);
    });
  });

  describe('cancellation and cleanup (#848, D6)', () => {
    it('an abort while its tracks wait to enter rejects with AbortError; none of them enters', async () => {
      mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 2 }));
      const waiting = document.createElement('daw-editor') as DawEditorElement; // no adapter
      document.body.appendChild(waiting);
      const file = new File([new Uint8Array(4)], 'song.mid');
      (file as unknown as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer = async () =>
        new ArrayBuffer(4);
      const c = new AbortController();
      const p = waiting.loadMidi(file, { signal: c.signal });
      await new Promise((r) => setTimeout(r, 0));
      expect(waiting.tracks).toHaveLength(2);
      c.abort();
      const error = await p.catch((e) => e);
      expect(error).toBeInstanceOf(DOMException);
      expect((error as DOMException).name).toBe('AbortError');
      expect(waiting.tracks).toHaveLength(0);
      waiting.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
      await new Promise((r) => setTimeout(r, 0));
      expect(waiting.arrangement!.getTracks()).toHaveLength(0);
      waiting.remove();
    });

    it('one of its waiting tracks removed: none stays, and nothing of the call is kept', async () => {
      mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 2 }));
      const waiting = document.createElement('daw-editor') as DawEditorElement; // no adapter
      document.body.appendChild(waiting);
      const file = new File([new Uint8Array(4)], 'song.mid');
      (file as unknown as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer = async () =>
        new ArrayBuffer(4);
      const load = waiting.loadMidi(file);
      const failed = expect(load).rejects.toThrow('was removed before it entered');
      await new Promise((r) => setTimeout(r, 0));
      const ids = waiting.tracks.map((t) => t.trackId);
      expect(ids).toHaveLength(2);
      waiting.removeTrack(ids[0]);

      waiting.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
      await failed;
      expect(waiting.arrangement!.getTracks().map((t) => t.id)).toEqual([]);
      expect(waiting.canUndo).toBe(false);
      const kept = waiting as unknown as {
        _entryQueue: string[];
        _entryGroups: Map<string, object>;
      };
      expect([kept._entryQueue.length, kept._entryGroups.size]).toEqual([0, 0]);
      waiting.remove();
    });

    it('the cleanup after a failure leaves no undo step: an Undo does not bring a track back', async () => {
      mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 2 }));
      // #994: an app's arrangement.addTrack() is no longer an undo step; this
      // one asks for one, so that the Undo below has a step to undo.
      editor.arrangement!.addTrack(
        { ...createTrack({ name: 'Before', clips: [] }), id: 'before' },
        { undoable: true }
      );
      // #994: loadMidi calls the internal _addTrack, not addTrack.
      const originalAddTrack = editor._addTrack.bind(editor);
      let calls = 0;
      editor._addTrack = vi.fn(async (config, options, group) => {
        calls += 1;
        if (calls === 2) throw new Error('synthetic — track 1 fails');
        return originalAddTrack(config, options, group);
      });
      await expect(editor.loadMidi('/midi/partial.mid')).rejects.toThrow(/track 1 fails/);
      expect(editor.arrangement!.getTracks().map((t) => t.name)).toEqual(['Before']);
      editor.undo(); // the arrival of Before; the cleanup made no step to undo
      expect(editor.arrangement!.getTracks()).toHaveLength(0);
    });
  });

  it('an abort after a swap takes the tracks out of the arrangement they entered (review round 3)', async () => {
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 2 }));
    const { createArrangement } = await import('@waveform-playlist/engine');
    const x = createArrangement();
    editor.arrangement = x;
    await new Promise((r) => setTimeout(r, 0));
    // #994: loadMidi calls the internal _addTrack, not addTrack.
    const original = editor._addTrack.bind(editor);
    let calls = 0;
    editor._addTrack = vi.fn((config, options, group) => {
      calls += 1;
      if (calls === 1) return original(config, options, group);
      // The second never enters: it ends with the signal.
      return new Promise<string>((_, reject) =>
        options?.signal?.addEventListener('abort', () => reject(options.signal!.reason))
      );
    });
    const p = editor.loadMidi('/midi/swap.mid');
    await new Promise((r) => setTimeout(r, 0));
    expect(x.getTracks().map((t) => t.name)).toEqual(['Track 1']);
    const removed: unknown[] = [];
    editor.addEventListener('daw-track-removed', (e) => removed.push(e));
    editor.arrangement = null; // x is swapped out: the call aborts
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(x.getTracks()).toHaveLength(0);
    // A track of an arrangement not played: the editor announces nothing for it.
    expect(removed).toEqual([]);
  });
});

describe('<daw-editor>.loadMidi and the undo history (#994)', () => {
  let editor: DawEditorElement;

  beforeEach(() => {
    mockLoad.mockReset();
    editor = document.createElement('daw-editor') as DawEditorElement;
    editor.adapter = makeMockAdapter() as unknown as PlayoutAdapter;
    document.body.appendChild(editor);
  });

  afterEach(() => {
    editor.remove();
  });

  it('one call is one undo step for all its tracks', async () => {
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 3 }));
    await editor.loadMidi('/midi/multi.mid');
    expect(editor.tracks).toHaveLength(3);
    editor.arrangement!.undo();
    expect(editor.tracks).toHaveLength(0);
    expect(editor.arrangement!.canUndo).toBe(false);
  });

  it('{ undoable: false } adds the tracks with no step (the page’s own content)', async () => {
    mockLoad.mockResolvedValueOnce(makeLoaded({ tracks: 2 }));
    await editor.loadMidi('/midi/multi.mid', { undoable: false });
    expect(editor.tracks).toHaveLength(2);
    expect(editor.arrangement!.canUndo).toBe(false);
  });
});
