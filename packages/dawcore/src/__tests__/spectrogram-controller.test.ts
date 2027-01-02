import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SpectrogramController } from '../controllers/spectrogram-controller';

const mockOrchestrator = {
  registerClip: vi.fn(),
  unregisterClip: vi.fn(),
  registeredClipIds: vi.fn((): string[] => []),
  registerCanvas: vi.fn(),
  unregisterCanvas: vi.fn(),
  setConfig: vi.fn(),
  setColorMap: vi.fn(),
  setTrackSettings: vi.fn(),
  setViewport: vi.fn(),
  setDevicePixelRatio: vi.fn(),
  dispose: vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
};

vi.mock('@dawcore/spectrogram', () => ({
  SpectrogramOrchestrator: vi.fn().mockImplementation(function () {
    return mockOrchestrator;
  }),
}));

const noSettings = () => new Map();

function makeHost() {
  return {
    addController: vi.fn(),
    removeController: vi.fn(),
    requestUpdate: vi.fn(),
    updateComplete: Promise.resolve(true),
    dispatchEvent: vi.fn(),
  };
}

function makeCanvasReg(canvasId = 'c') {
  return {
    canvasId,
    canvas: {} as OffscreenCanvas,
    clipId: 'c1',
    trackId: 't1',
    channelIndex: 0,
    chunkIndex: 0,
    globalPixelOffset: 0,
    widthPx: 100,
    heightPx: 100,
  };
}

describe('SpectrogramController', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lazily creates orchestrator on first registerCanvas', async () => {
    const host = makeHost();
    const controller = new SpectrogramController(host, () => new Worker(''), noSettings);
    const mod = await import('@dawcore/spectrogram');
    expect(mod.SpectrogramOrchestrator).not.toHaveBeenCalled();
    controller.registerCanvas(makeCanvasReg());
    expect(mod.SpectrogramOrchestrator).toHaveBeenCalledTimes(1);
  });

  it('dispose terminates the orchestrator if created', () => {
    const host = makeHost();
    const controller = new SpectrogramController(host, () => new Worker(''), noSettings);
    controller.registerCanvas(makeCanvasReg());
    controller.dispose();
    expect(mockOrchestrator.dispose).toHaveBeenCalledTimes(1);
  });

  it('dispose is a no-op when orchestrator was never created', () => {
    const host = makeHost();
    const controller = new SpectrogramController(host, () => new Worker(''), noSettings);
    controller.dispose();
    expect(mockOrchestrator.dispose).not.toHaveBeenCalled();
  });

  it("creates the orchestrator with the editor's config and colour map, and passes changes on", async () => {
    const controller = new SpectrogramController(makeHost(), () => new Worker(''), noSettings);
    const config = { fftSize: 1024, frequencyScale: 'mel' } as const;
    controller.setEditorConfig(config);
    controller.setEditorColorMap('magma');
    controller.registerCanvas(makeCanvasReg());
    const mod = await import('@dawcore/spectrogram');
    // As given: a hop size comes from the FFT size where it is drawn.
    expect(vi.mocked(mod.SpectrogramOrchestrator).mock.calls[0][0]).toMatchObject({
      config,
      colorMap: 'magma',
    });
    expect(mockOrchestrator.setConfig).not.toHaveBeenCalled();

    controller.setEditorConfig({ fftSize: 512 });
    expect(mockOrchestrator.setConfig.mock.calls).toEqual([[{ fftSize: 512 }]]);
    expect(mockOrchestrator.setColorMap).not.toHaveBeenCalled();
    controller.setEditorConfig(null);
    controller.setEditorColorMap(null);
    expect(mockOrchestrator.setConfig).toHaveBeenLastCalledWith({});
    expect(mockOrchestrator.setColorMap.mock.calls).toEqual([['viridis']]);
  });

  it('gives a new orchestrator the settings of every track, and takes away those that are gone', () => {
    const [a, b] = [{ colorMap: 'magma' }, { config: { fftSize: 256 } }] as const;
    let settings = new Map<string, object>([
      ['a', a],
      ['b', b],
    ]);
    const controller = new SpectrogramController(
      makeHost(),
      () => new Worker(''),
      () => settings
    );
    controller.syncTrackSettings();
    expect(mockOrchestrator.setTrackSettings).not.toHaveBeenCalled();
    controller.registerCanvas(makeCanvasReg());
    expect(mockOrchestrator.setTrackSettings.mock.calls).toEqual([
      ['a', a],
      ['b', b],
    ]);
    mockOrchestrator.setTrackSettings.mockClear();

    settings = new Map([['b', b]]);
    controller.syncTrackSettings();
    controller.syncTrackSettings();
    expect(mockOrchestrator.setTrackSettings.mock.calls).toEqual([
      ['a', null],
      ['b', b],
      ['b', b],
    ]);

    // A new one was told nothing yet.
    controller.dispose();
    settings = new Map();
    mockOrchestrator.setTrackSettings.mockClear();
    controller.registerCanvas(makeCanvasReg());
    expect(mockOrchestrator.setTrackSettings).not.toHaveBeenCalled();
  });
});

describe('SpectrogramController gives the orchestrator the clips there are', () => {
  let held: string[];
  beforeEach(() => {
    vi.clearAllMocks();
    held = [];
    mockOrchestrator.registeredClipIds.mockImplementation(() => held);
  });
  afterEach(() => mockOrchestrator.registeredClipIds.mockImplementation(() => []));

  const clipsOf = (...ids: string[]) =>
    new Map(
      ids.map((clipId) => [
        clipId,
        {
          clipId,
          trackId: 't1',
          channelData: [new Float32Array(4)],
          sampleRate: 48000,
          durationSamples: 4,
          offsetSamples: 0,
        },
      ])
    );

  it('registers each, and releases what it holds of the others', () => {
    const controller = new SpectrogramController(makeHost(), () => new Worker(''), noSettings);
    const clips = clipsOf('c2', 'c3');
    controller.syncClips(clipsOf('c1', 'c2'));
    held = ['c1', 'c2'];
    mockOrchestrator.registerClip.mockClear();
    controller.syncClips(clips);
    expect(mockOrchestrator.unregisterClip.mock.calls).toEqual([['c1']]);
    expect(mockOrchestrator.registerClip.mock.calls).toEqual([
      [clips.get('c2')],
      [clips.get('c3')],
    ]);
  });

  it('without a clip it makes no orchestrator', async () => {
    const { SpectrogramOrchestrator } = await import('@dawcore/spectrogram');
    const controller = new SpectrogramController(makeHost(), () => new Worker(''), noSettings);
    controller.syncClips(new Map());
    expect(SpectrogramOrchestrator).not.toHaveBeenCalled();
  });
});

// #998: the orchestrator draws at the ratio the canvases are sized for, and
// follows a change of it (browser zoom, another screen).
describe('SpectrogramController and the device pixel ratio', () => {
  let listeners: Set<() => void>;
  beforeEach(() => {
    vi.clearAllMocks();
    listeners = new Set();
    vi.stubGlobal('devicePixelRatio', 1.25);
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: (_: string, cb: () => void) => listeners.add(cb),
      removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
    }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('creates the orchestrator at the current ratio', async () => {
    const controller = new SpectrogramController(makeHost(), () => new Worker(''), noSettings);
    controller.hostConnected();
    controller.registerCanvas(makeCanvasReg());
    const mod = await import('@dawcore/spectrogram');
    expect(vi.mocked(mod.SpectrogramOrchestrator).mock.calls[0][0]).toMatchObject({
      devicePixelRatio: 1.25,
    });
    controller.hostDisconnected();
  });

  it('gives the orchestrator a new ratio, and stops listening when disconnected', () => {
    const controller = new SpectrogramController(makeHost(), () => new Worker(''), noSettings);
    controller.hostConnected();
    controller.registerCanvas(makeCanvasReg());

    vi.stubGlobal('devicePixelRatio', 2);
    [...listeners].forEach((cb) => cb());
    expect(mockOrchestrator.setDevicePixelRatio).toHaveBeenCalledWith(2);

    controller.hostDisconnected();
    expect(listeners.size).toBe(0);
  });
});
