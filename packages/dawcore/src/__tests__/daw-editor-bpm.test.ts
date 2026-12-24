import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';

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
    setTempo: vi.fn(),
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
    adapter.setTempo.mockClear();

    editor.bpm = 140;

    expect(adapter.setTempo).toHaveBeenCalledWith(140, undefined);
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
    const track = { id: 't', kind: 'audio', name: 't', muted: false, soloed: false };
    const times = { start: 2, duration: 1, offset: 0, sourceDuration: 9, gain: 1 };
    const clips = [{ id: 'c', audioBuffer: buffer, ...times }];
    editor.arrangement.setTracks([{ ...track, volume: 1, pan: 0, clips }]);
    editor.engine.moveClip('c', 1);
    editor.bpm = 140;
    editor.undo();
    expect(editor.arrangement.getTracks()[0].clips[0].start).toBeCloseTo((2 * 120) / 140, 8);
    editor.redo();
    expect(editor.arrangement.getTracks()[0].clips[0].start).toBeCloseTo((3 * 120) / 140, 8);
  });

  it('is display-only when both tick callbacks are set', async () => {
    const { editor, adapter } = await makeEditor({ callbacks: true });
    adapter.setTempo.mockClear();

    editor.bpm = 140;

    expect(adapter.setTempo).not.toHaveBeenCalled();
    expect(editor.bpm).toBe(140); // readout still updates
  });

  it('is display-only when both callbacks are assigned after the engine is built', async () => {
    // Realistic variable-tempo order: build editor → analyze audio → install
    // callbacks → set bpm readout. _hasTickCallbacks must be a live check,
    // not a build-time snapshot.
    const { editor, adapter } = await makeEditor();
    editor.secondsToTicks = (s: number) => Math.round((s * 120 * 960) / 60);
    editor.ticksToSeconds = (t: number) => (t * 60) / (120 * 960);
    adapter.setTempo.mockClear();

    editor.bpm = 140;

    expect(adapter.setTempo).not.toHaveBeenCalled();
    expect(editor.bpm).toBe(140);
  });

  it('still forwards when only one callback is set (both required)', async () => {
    const { editor, adapter } = await makeEditor();
    editor.secondsToTicks = (s: number) => Math.round((s * 120 * 960) / 60);
    adapter.setTempo.mockClear();

    editor.bpm = 140;

    expect(adapter.setTempo).toHaveBeenCalledWith(140, undefined);
  });

  it('skips the initial engine-build setTempo forward when callbacks are set', async () => {
    const { adapter } = await makeEditor({ callbacks: true });

    expect(adapter.setTempo).not.toHaveBeenCalled();
  });

  it('gives the adapter a bpm the page set when the engine is built, and none otherwise', async () => {
    expect((await makeEditor()).adapter.setTempo).not.toHaveBeenCalled();
    for (const bpm of [100, 120]) {
      const { adapter } = await makeEditor({ bpm });
      expect(adapter.setTempo.mock.calls.map(([given]) => given)).toEqual([bpm]);
    }
  });

  it('a bpm the adapter throws on when the engine is built is warned about, and the build goes on', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const adapter = makeMockAdapter();
    adapter.setTempo.mockImplementation(() => {
      throw new Error('no');
    });
    const { editor } = await makeEditor({ bpm: 100, adapter });
    expect(editor.engine.getState().bpm).toBe(120);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('bpm 100'), expect.any(Error));
  });
});
