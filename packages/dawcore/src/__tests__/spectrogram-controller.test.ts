import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SpectrogramController } from '../controllers/spectrogram-controller';

const mockOrchestrator = {
  registerClip: vi.fn(),
  unregisterClip: vi.fn(),
  registerCanvas: vi.fn(),
  unregisterCanvas: vi.fn(),
  setConfig: vi.fn(),
  setColorMap: vi.fn(),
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
    const controller = new SpectrogramController(host, () => new Worker(''));
    const mod = await import('@dawcore/spectrogram');
    expect(mod.SpectrogramOrchestrator).not.toHaveBeenCalled();
    controller.registerCanvas(makeCanvasReg());
    expect(mod.SpectrogramOrchestrator).toHaveBeenCalledTimes(1);
  });

  it('dispose terminates the orchestrator if created', () => {
    const host = makeHost();
    const controller = new SpectrogramController(host, () => new Worker(''));
    controller.registerCanvas(makeCanvasReg());
    controller.dispose();
    expect(mockOrchestrator.dispose).toHaveBeenCalledTimes(1);
  });

  it('dispose is a no-op when orchestrator was never created', () => {
    const host = makeHost();
    const controller = new SpectrogramController(host, () => new Worker(''));
    controller.dispose();
    expect(mockOrchestrator.dispose).not.toHaveBeenCalled();
  });

  it('editor config + colorMap are applied after lazy orchestrator creation', () => {
    const host = makeHost();
    const controller = new SpectrogramController(host, () => new Worker(''));
    controller.setEditorConfig({ fftSize: 2048, frequencyScale: 'mel' });
    controller.setEditorColorMap('magma');
    controller.registerCanvas(makeCanvasReg());

    const lastConfig = mockOrchestrator.setConfig.mock.lastCall?.[0];
    const lastColorMap = mockOrchestrator.setColorMap.mock.lastCall?.[0];
    expect(lastConfig.fftSize).toBe(2048);
    expect(lastColorMap).toBe('magma');
  });
});

// #1003: a clip can be released by the path that removed it and by the
// arrangement change that follows; the orchestrator hears of it once, and
// never of a clip this controller did not register.
describe('SpectrogramController releases clip audio once', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function clipReg(clipId: string) {
    return {
      clipId,
      trackId: 't1',
      channelData: [new Float32Array(4)],
      sampleRate: 48000,
      durationSamples: 4,
      offsetSamples: 0,
    };
  }

  it('a second release, and the release of a clip never registered, reach nothing', () => {
    const controller = new SpectrogramController(makeHost(), () => new Worker(''));
    controller.registerClipAudio(clipReg('c1'));
    controller.unregisterClipAudio('c1');
    controller.unregisterClipAudio('c1');
    controller.unregisterClipAudio('never');
    expect(mockOrchestrator.unregisterClip.mock.calls).toEqual([['c1']]);
  });

  it('a clip registered again after its release is released again', () => {
    const controller = new SpectrogramController(makeHost(), () => new Worker(''));
    controller.registerClipAudio(clipReg('c1'));
    controller.unregisterClipAudio('c1');
    controller.registerClipAudio(clipReg('c1'));
    controller.unregisterClipAudio('c1');
    expect(mockOrchestrator.unregisterClip.mock.calls).toEqual([['c1'], ['c1']]);
  });

  it('after dispose, a clip the disposed orchestrator held is not released on a new one', () => {
    const controller = new SpectrogramController(makeHost(), () => new Worker(''));
    controller.registerClipAudio(clipReg('c1'));
    controller.dispose();
    controller.registerCanvas(makeCanvasReg()); // a new orchestrator
    controller.unregisterClipAudio('c1');
    expect(mockOrchestrator.unregisterClip).not.toHaveBeenCalled();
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
    const controller = new SpectrogramController(makeHost(), () => new Worker(''));
    controller.hostConnected();
    controller.registerCanvas(makeCanvasReg());
    const mod = await import('@dawcore/spectrogram');
    expect(vi.mocked(mod.SpectrogramOrchestrator).mock.calls[0][0]).toMatchObject({
      devicePixelRatio: 1.25,
    });
    controller.hostDisconnected();
  });

  it('gives the orchestrator a new ratio, and stops listening when disconnected', () => {
    const controller = new SpectrogramController(makeHost(), () => new Worker(''));
    controller.hostConnected();
    controller.registerCanvas(makeCanvasReg());

    vi.stubGlobal('devicePixelRatio', 2);
    [...listeners].forEach((cb) => cb());
    expect(mockOrchestrator.setDevicePixelRatio).toHaveBeenCalledWith(2);

    controller.hostDisconnected();
    expect(listeners.size).toBe(0);
  });
});
