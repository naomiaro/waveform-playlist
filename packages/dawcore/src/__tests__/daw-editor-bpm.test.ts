import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';

beforeAll(async () => {
  await import('../elements/daw-editor');
});

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.querySelectorAll('daw-editor').forEach((e) => e.remove());
});

function makeMockAdapter() {
  // Minimal PlayoutAdapter stub — engine accepts but doesn't actually play.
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
    setLoop: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    init: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn(),
    isPlaying: vi.fn().mockReturnValue(false),
  };
}

/** The bpms the adapter was told, one for each call that is not a letting go. */
const toldBpms = ({ setMusicalTime }: ReturnType<typeof makeMockAdapter>) =>
  setMusicalTime.mock.calls.flatMap(([time]) => (time ? [time.tempos[0]?.bpm ?? 120] : []));
/** It throws at the tempos an engine tells it, until it is told `null`. */
const throwing = (adapter: ReturnType<typeof makeMockAdapter>) =>
  adapter.setMusicalTime.mockImplementation((time: unknown) => {
    if (time) throw new Error('no tempo');
  });

async function makeEditor(
  opts: { callbacks?: boolean; bpm?: number; adapter?: ReturnType<typeof makeMockAdapter> } = {}
) {
  const editor = document.createElement('daw-editor') as any;
  const adapter = opts.adapter ?? makeMockAdapter();
  editor.adapter = adapter;
  if (opts.bpm) editor.bpm = opts.bpm;
  if (opts.callbacks) {
    // Both callbacks present = external tempo map is authoritative
    editor.secondsToTicks = (s: number) => Math.round((s * 120 * 960) / 60);
    editor.ticksToSeconds = (t: number) => (t * 60) / (120 * 960);
  }
  document.body.appendChild(editor);
  await editor.ready(); // builds the engine without tracks
  return { editor, adapter };
}

describe('<daw-editor> bpm tempo forwarding (#407)', () => {
  it('forwards bpm to the adapter when no tick callbacks are set', async () => {
    const { editor, adapter } = await makeEditor();
    adapter.setMusicalTime.mockClear();

    editor.bpm = 140;

    expect(toldBpms(adapter)).toEqual([140]);
  });

  it('moves the loop with its beats, and the adapter loops over its new times', async () => {
    const { editor, adapter } = await makeEditor();
    editor.engine.setLoopRegion(2, 2.6);
    editor.engine.setLoopEnabled(true);

    editor.bpm = 140;

    const { loopStart, loopEnd } = editor.engine.getState();
    expect(loopStart).toBeCloseTo((2 * 120) / 140, 8);
    expect(loopEnd).toBeCloseTo((2.6 * 120) / 140, 8);
    expect(adapter.setLoop).toHaveBeenLastCalledWith(true, loopStart, loopEnd);
    editor.bpm = 120;
    expect(editor.engine.getState().loopStart).toBeCloseTo(2, 8);
  });

  it('an undo after a change of bpm brings a clip back to its beat', async () => {
    const { editor } = await makeEditor();
    const buffer = { duration: 9, sampleRate: 48000, length: 432000, numberOfChannels: 1 };
    const track = { id: 't', kind: 'audio', timebase: 'ticks', name: 't' };
    const mix = { muted: false, soloed: false, volume: 1, pan: 0 };
    const times = { start: 2, duration: 1, offset: 0, sourceDuration: 9, gain: 1 };
    const clips = [{ id: 'c', audioBuffer: buffer, ...times }];
    editor.arrangement.setTracks([{ ...track, ...mix, clips }]);
    editor.engine.moveClip('c', 1);
    editor.bpm = 140;
    editor.undo();
    expect(editor.arrangement.getTracks()[0].clips[0].start).toBeCloseTo((2 * 120) / 140, 8);
    editor.redo();
    expect(editor.arrangement.getTracks()[0].clips[0].start).toBeCloseTo((3 * 120) / 140, 8);
  });

  it('is display-only when both tick callbacks are set', async () => {
    const { editor, adapter } = await makeEditor({ callbacks: true });
    adapter.setMusicalTime.mockClear();

    editor.bpm = 140;

    expect(adapter.setMusicalTime).not.toHaveBeenCalled();
    expect(editor.bpm).toBe(140); // readout still updates
  });

  it('is display-only when both callbacks are assigned after the engine is built', async () => {
    // Realistic variable-tempo order: build editor → analyze audio → install
    // callbacks → set bpm readout. _hasTickCallbacks must be a live check,
    // not a build-time snapshot.
    const { editor, adapter } = await makeEditor();
    editor.secondsToTicks = (s: number) => Math.round((s * 120 * 960) / 60);
    editor.ticksToSeconds = (t: number) => (t * 60) / (120 * 960);
    adapter.setMusicalTime.mockClear();

    editor.bpm = 140;

    expect(adapter.setMusicalTime).not.toHaveBeenCalled();
    expect(editor.bpm).toBe(140);
  });

  it('still forwards when only one callback is set (both required)', async () => {
    const { editor, adapter } = await makeEditor();
    editor.secondsToTicks = (s: number) => Math.round((s * 120 * 960) / 60);
    adapter.setMusicalTime.mockClear();

    editor.bpm = 140;

    expect(toldBpms(adapter)).toEqual([140]);
  });

  it('a bpm set before the callbacks is the tempo; one set after them is a number to show', async () => {
    const { editor, adapter } = await makeEditor({ callbacks: true, bpm: 100 });
    expect(toldBpms(adapter)).toEqual([100]);
    editor.bpm = 140;
    expect(editor.arrangement.musicalTime.tempos).toMatchObject([{ tick: 0, bpm: 100 }]);
  });

  it('tells the adapter the bpm the page set when the engine is built, else 120', async () => {
    expect(toldBpms((await makeEditor()).adapter)).toEqual([120]);
    for (const bpm of [100, 120]) {
      const { adapter } = await makeEditor({ bpm });
      expect(toldBpms(adapter).pop()).toBe(bpm);
    }
  });

  it('an adapter that throws on the bpm when the engine is built: no engine, one daw-error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const adapter = makeMockAdapter();
    throwing(adapter);
    const editor = document.createElement('daw-editor') as any;
    const errors: any[] = [];
    editor.addEventListener('daw-error', (e: CustomEvent) => errors.push(e.detail));
    editor.setAttribute('bpm', '100');
    editor.adapter = adapter;
    document.body.appendChild(editor);
    await editor.updateComplete;

    expect(errors).toEqual([{ operation: 'engine', error: expect.any(Error) }]);
    expect(errors[0].error.message).toBe('no tempo');
    expect(editor.engine).toBeNull();
    expect(adapter.setTracks).not.toHaveBeenCalled();
    await expect(editor.ready()).rejects.toThrow('no tempo');
    await editor.play();
    expect(adapter.play).not.toHaveBeenCalled();
    expect(editor.isPlaying).toBe(false);
    // The bpm of the page waits for the next adapter.
    expect(editor.bpm).toBe(100);

    const next = makeMockAdapter();
    editor.adapter = next;
    await editor.ready();
    expect(toldBpms(next).pop()).toBe(100);
    expect(editor.engine.getState().bpm).toBe(100);
  });

  it('a failed build sends one daw-error, and nothing tries again by itself', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const adapter = makeMockAdapter();
    throwing(adapter);
    const editor = document.createElement('daw-editor') as any;
    const errors: string[] = [];
    editor.addEventListener('daw-error', (e: CustomEvent) => errors.push(e.detail.operation));
    editor.bpm = 100;
    editor.adapter = adapter;
    document.body.appendChild(editor);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(errors).toEqual(['engine']);
    expect(toldBpms(adapter)).toHaveLength(1);
  });

  it('a build that fails leaves the ppqn and the meter as the page set them', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const adapter = { ...makeMockAdapter(), ppqn: 5 };
    throwing(adapter);
    const editor = document.createElement('daw-editor') as any;
    editor.ppqn = 480;
    editor.timeSignature = [7, 8];
    editor.meterEntries = [
      { tick: 0, numerator: 7, denominator: 8 },
      { tick: 1680, numerator: 4, denominator: 4 },
    ];
    const asSet = [editor.ppqn, editor.timeSignature, editor.meterEntries];
    editor.bpm = 100;
    editor.adapter = adapter;
    document.body.appendChild(editor);
    await editor.updateComplete;
    expect(editor.engine).toBeNull();
    expect([editor.ppqn, editor.timeSignature, editor.meterEntries]).toEqual(asSet);
    const setPpqn = vi.fn();
    editor.adapter = { ...makeMockAdapter(), ppqn: 480, setPpqn };
    await editor.ready();
    expect(setPpqn).toHaveBeenCalledWith(480);
    expect([editor.ppqn, editor.timeSignature, editor.meterEntries]).toEqual(asSet);
    // It is still the page's: an adapter that counts otherwise is named again.
    const warn = vi.mocked(console.warn);
    warn.mockClear();
    const insertAgain = async (next: unknown) => {
      editor.remove();
      await Promise.resolve();
      editor.adapter = next;
      document.body.appendChild(editor);
      await editor.ready();
    };
    await insertAgain(makeMockAdapter());
    expect(warn.mock.calls.flat().join()).toContain("ppqn 480 replaced by the adapter's ppqn 960");
  });

  it('the same adapter can be tried again with ready()', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const adapter = makeMockAdapter();
    adapter.setMusicalTime.mockImplementationOnce(() => {
      throw new Error('no tempo');
    });
    const { editor } = await makeEditor({ bpm: 100, adapter });
    expect(toldBpms(adapter).pop()).toBe(100);
    expect(editor.engine.getState().bpm).toBe(100);
  });
});

describe('<daw-editor> bpm after a tempo that was refused', () => {
  /** `bpm`, then 60: one bpm for all of it would replace both, and is refused. */
  const several = (bpm: number) => ({
    tempos: [
      { tick: 0, bpm },
      { tick: 9600, bpm: 60 },
    ],
    meters: [],
  });
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it.each(['property', 'attribute'])('set by the %s: the tempo in use', async (way) => {
    const { editor } = await makeEditor();
    editor.arrangement.setMusicalTime(several(90));
    await editor.updateComplete;
    const updated = vi.spyOn(editor, 'updated');
    if (way === 'property') editor.bpm = 100;
    else editor.setAttribute('bpm', '100');
    expect(editor.bpm).toBe(90);
    // The page's own text stays.
    expect(editor.getAttribute('bpm')).toBe(way === 'property' ? null : '100');
    await editor.updateComplete;
    expect(updated.mock.calls.some(([map]: any) => map.has('bpm'))).toBe(false);
  });

  it('set before there is an engine: kept until the arrangement gets another tempo', async () => {
    const editor = document.createElement('daw-editor') as any;
    editor.setAttribute('bpm', '100');
    document.body.appendChild(editor);
    expect(editor.bpm).toBe(100);
    editor.arrangement.setMusicalTime(several(90));
    expect(editor.bpm).toBe(90);
    editor.adapter = makeMockAdapter();
    expect(editor.bpm).toBe(90);
    expect(editor.getAttribute('bpm')).toBe('100');
    // Taken out of the page, it still says what was in use. It is not asked for again.
    editor.remove();
    await Promise.resolve();
    expect(editor.bpm).toBe(90);
    editor.arrangement.setMusicalTime({ tempos: [{ tick: 0, bpm: 80 }], meters: [] });
    editor.adapter = makeMockAdapter();
    document.body.appendChild(editor);
    expect(editor.bpm).toBe(80);
  });

  it('an arrangement without a tempo that is put in is at 120, not at one the page set before', async () => {
    const { editor } = await makeEditor({ bpm: 90 });
    editor.remove();
    await Promise.resolve();
    editor.arrangement = createArrangement();
    const next = makeMockAdapter();
    editor.adapter = next;
    document.body.appendChild(editor);
    expect(toldBpms(next).pop()).toBe(120);
    expect(editor.bpm).toBe(120);
  });

  it('neither a refused bpm nor the one there is stops a drag of an annotation', async () => {
    const { editor } = await makeEditor({ bpm: 90 });
    editor.arrangement.setMusicalTime(several(90));
    const cancel = vi.spyOn(editor._annotationDrag, 'cancel');
    editor.bpm = 90;
    editor.bpm = 100;
    editor.timeSignature = [4, 4];
    editor.meterEntries = null;
    editor.meterEntries = [{ tick: 0, numerator: 4, denominator: 4 }];
    expect(cancel).not.toHaveBeenCalled();
    editor.arrangement.setMusicalTime({ tempos: [], meters: [] });
    cancel.mockClear();
    editor.bpm = 120;
    expect(cancel).not.toHaveBeenCalled();
  });

  it('with tick callbacks the bpm to show stops no drag, and the editor updates for it', async () => {
    const { editor } = await makeEditor({ callbacks: true });
    await editor.updateComplete;
    const cancel = vi.spyOn(editor._annotationDrag, 'cancel');
    const updated = vi.spyOn(editor, 'updated');
    editor.bpm = 90;
    await editor.updateComplete;
    expect(cancel).not.toHaveBeenCalled();
    expect(updated.mock.calls.map(([map]: any) => map.get('bpm'))).toEqual([120]);
  });

  it.each(['secondsToTicks', 'ticksToSeconds'])(
    'without %s alone the bpm to show goes, and the editor updates for it',
    async (name) => {
      const { editor } = await makeEditor({ callbacks: true });
      editor.bpm = 90;
      await editor.updateComplete;
      const updated = vi.spyOn(editor, 'updated');
      editor[name] = undefined;
      expect(editor.bpm).toBe(120);
      await editor.updateComplete;
      expect(updated.mock.calls.map(([map]: any) => map.get('bpm'))).toEqual([90]);
    }
  );

  it.each(['taken out', 'given another arrangement'])(
    'without its tick callbacks again, and %s: the tempo that was in use',
    async (way) => {
      const { editor } = await makeEditor({ callbacks: true });
      editor.bpm = 90;
      expect([editor.bpm, editor.engine.getState().bpm]).toEqual([90, 120]);
      editor.secondsToTicks = undefined;
      editor.ticksToSeconds = undefined;
      expect(editor.bpm).toBe(120);
      if (way === 'taken out') {
        editor.remove();
        await Promise.resolve();
      } else {
        editor._releaseEngine();
      }
      expect(editor.engine).toBeNull();
      expect(editor.bpm).toBe(120);
      const next = makeMockAdapter();
      editor.adapter = next;
      if (way === 'taken out') document.body.appendChild(editor);
      await editor.ready();
      expect([editor.bpm, toldBpms(next).pop()]).toEqual([120, 120]);
    }
  );

  it('a removed attribute asks for 120, which can be refused too', async () => {
    const { editor } = await makeEditor();
    editor.setAttribute('bpm', '90');
    editor.arrangement.setMusicalTime(several(90));
    editor.removeAttribute('bpm');
    expect(editor.bpm).toBe(90);
  });
});
