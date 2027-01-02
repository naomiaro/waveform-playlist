// A clip drawn in several views, and what a registration can give anew: each view has
// bounds of its own (`viewBounds`), and one FFT covers the canvases of one view.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CanvasRegistration, ViewportState } from '../src/orchestrator/registrations';
import type { ViewportBounds } from '../src';
import { ONE_BY_ONE, makeOrchestratorWithMockPool, settle } from './helpers/orchestratorTestUtils';

const showing = (from: number): ViewportBounds => ({
  visibleStartPx: from,
  visibleEndPx: from + 1000,
  bufferStartPx: from - 1000,
  bufferEndPx: from + 2000,
});
const shared = (from = 0): ViewportState => ({ ...showing(from), samplesPerPixel: 10 });

function setup() {
  const { orch, mockPool } = makeOrchestratorWithMockPool(ONE_BY_ONE);
  const clip = {
    audio: {},
    clipId: 'c',
    trackId: 't',
    channelData: [new Float32Array(60_000), new Float32Array(60_000)],
    sampleRate: 48000,
    offsetSamples: 0,
    durationSamples: 60_000,
  };
  orch.registerClip(clip);
  const register = (canvasId: string, chunkIndex: number, more: Partial<CanvasRegistration> = {}) =>
    orch.registerCanvas({
      canvasId,
      canvas: {} as OffscreenCanvas,
      clipId: 'c',
      trackId: 't',
      channelIndex: 0,
      chunkIndex,
      globalPixelOffset: chunkIndex * 1000,
      widthPx: 1000,
      heightPx: 50,
      ...more,
    });
  const draws = () => mockPool.renderChunks.mock.calls.map(([{ canvasIds }]) => canvasIds);
  return { orch, mockPool, clip, register, draws };
}

afterEach(() => vi.restoreAllMocks());

describe('SpectrogramOrchestrator: views', () => {
  it('draws what is on screen of each view first, and each view by itself', async () => {
    const { orch, mockPool, register, draws } = setup();
    const [left, right] = [() => showing(0), () => showing(3000)];
    for (const chunk of [0, 1, 2, 3]) {
      register(`left-${chunk}`, chunk, { viewBounds: left });
      register(`right-${chunk}`, chunk, { viewBounds: right });
    }
    orch.setViewport(shared());
    await settle();
    expect(draws()).toEqual([
      ['left-0'],
      ['right-3'],
      ['left-1'],
      ['right-2'],
      ['right-0', 'right-1'],
      ['left-2', 'left-3'],
    ]);
    expect(mockPool.computeFFT).toHaveBeenCalledTimes(6);
  });

  it('measures a view once for each look at the canvases, and follows its scroll', async () => {
    const { orch, register, draws } = setup();
    let from = 0;
    const bounds = vi.fn(() => showing(from));
    for (let chunk = 0; chunk < 20; chunk++) register(`c-${chunk}`, chunk, { viewBounds: bounds });
    from = 9000;
    orch.setViewport(shared());
    await settle();
    expect(draws().slice(0, 2)).toEqual([['c-9'], ['c-8']]);
    expect(bounds.mock.calls.length).toBeLessThan(40); // not 20 for each draw
  });

  it('follows a view that scrolls by itself while another draw is under way', async () => {
    const { orch, mockPool, register, draws } = setup();
    let answer = () => {};
    mockPool.computeFFT.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve({ cacheKey: 'k' })))
    );
    let from = 0;
    const own = () => showing(from);
    for (const chunk of [0, 1, 7]) register(`c-${chunk}`, chunk, { viewBounds: own });
    orch.setViewport(shared());
    await settle();
    from = 7000;
    answer();
    await settle();
    expect(draws()).toEqual([['c-0'], ['c-7'], ['c-1']]);
  });

  it('a track is ready when what is on screen of it in every view is shown', async () => {
    const { orch, mockPool, register } = setup();
    const shows: Array<() => void> = [];
    mockPool.renderChunks.mockImplementation(async (_params, _generation, show) => {
      shows.push(show);
    });
    const ready = vi.fn();
    orch.addEventListener('viewport-ready', ready);
    register('left', 0, { viewBounds: () => showing(0) });
    register('right', 5, { viewBounds: () => showing(5000) });
    orch.setViewport(shared());
    await settle();
    expect(shows).toHaveLength(2);
    shows[0]();
    expect(ready).not.toHaveBeenCalled();
    shows[1]();
    expect(ready).toHaveBeenCalledTimes(1);
  });

  it('a draw on screen in its own view goes on when a canvas comes on screen in another', async () => {
    const { orch, mockPool, register, draws } = setup();
    let answer = () => {};
    mockPool.computeFFT.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve({ cacheKey: 'k' })))
    );
    register('right', 9, { viewBounds: () => showing(9000) });
    orch.setViewport(shared());
    await settle();
    mockPool.abortGeneration.mockClear();
    register('left', 0);
    await settle();
    expect(mockPool.abortGeneration).not.toHaveBeenCalled();
    answer();
    await settle();
    expect(draws()).toEqual([['right'], ['left']]);
  });

  it('a clip may begin elsewhere in another view: no warning of its layout', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { register } = setup();
    const left = () => showing(0);
    register('left', 0, { viewBounds: left });
    register('right', 0, { viewBounds: () => showing(0), globalPixelOffset: 50 });
    expect(warn).not.toHaveBeenCalled();
    register('left-1', 1, { viewBounds: left, globalPixelOffset: 1050 });
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('SpectrogramOrchestrator: canvases', () => {
  it('of two heights are drawn each at its own', async () => {
    const { orch, mockPool, register } = setup();
    register('low', 0);
    register('high', 0, { heightPx: 90 });
    orch.setViewport(shared());
    await settle();
    expect(mockPool.renderChunks.mock.calls.map(([p]) => [p.canvasIds, p.canvasHeight])).toEqual([
      [['low'], 50],
      [['high'], 90],
    ]);
  });

  it.each<[string, Partial<CanvasRegistration>]>([
    ['another mix of the channels', { mono: true }],
    ['other stretches', { segments: [{ start: 0, end: 1.25, pixelStart: 0, pixelEnd: 2000 }] }],
    ['a part as long from elsewhere', { part: { offsetSamples: 9, durationSamples: 60_000 } }],
    ['a shorter part', { part: { offsetSamples: 0, durationSamples: 50_000 } }],
  ])('of %s are computed by themselves', async (_, more) => {
    const { orch, mockPool, register, draws } = setup();
    register('one', 0);
    register('two', 1, more);
    orch.setViewport({ ...shared(), visibleEndPx: 2000 });
    await settle();
    expect(draws()).toEqual([['one'], ['two']]);
    expect(mockPool.computeFFT).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['the audio lacks', 2, false],
    ['the mono mix has not', 1, true],
  ])(
    'of a channel that %s have nothing to draw, and hold nothing back',
    async (_, channelIndex, mono) => {
      const { orch, register, draws } = setup();
      const ready = vi.fn();
      const onDrawn = vi.fn();
      orch.addEventListener('viewport-ready', ready);
      register('ch0', 0, { mono });
      register('blank', 0, { channelIndex, mono, onDrawn });
      orch.setViewport(shared());
      await settle();
      expect(draws()).toEqual([['ch0']]);
      expect(ready).toHaveBeenCalledTimes(1);
      expect(onDrawn).not.toHaveBeenCalled();
      orch.setViewport(shared());
      await settle();
      expect(draws()).toHaveLength(1);
    }
  );

  it('the channels of neighbouring chunks share one FFT', async () => {
    const { orch, mockPool, register, draws } = setup();
    for (const channelIndex of [0, 1]) {
      for (const chunk of [0, 1]) register(`ch${channelIndex}-${chunk}`, chunk, { channelIndex });
    }
    orch.setViewport({ ...shared(), visibleEndPx: 2000 });
    await settle();
    expect(mockPool.computeFFT).toHaveBeenCalledTimes(1);
    expect(draws()).toEqual([
      ['ch0-0', 'ch0-1'],
      ['ch1-0', 'ch1-1'],
    ]);
  });

  it("one that is of the mono mix now is drawn again at its clip's next registration", async () => {
    const { orch, mockPool, clip } = setup();
    let mono = false;
    orch.registerCanvas({
      canvasId: 'one',
      canvas: {} as OffscreenCanvas,
      clipId: 'c',
      trackId: 't',
      channelIndex: 0,
      chunkIndex: 0,
      globalPixelOffset: 0,
      widthPx: 1000,
      heightPx: 50,
      get mono() {
        return mono;
      },
    });
    orch.setViewport(shared());
    await settle();
    mockPool.computeFFT.mockClear();
    mono = true;
    orch.registerClip(clip);
    await settle();
    expect(mockPool.computeFFT.mock.calls.map(([p]) => p.mono)).toEqual([true]);
  });

  it('are known by their id; one registered over another takes its place', async () => {
    const { orch, mockPool, register, draws } = setup();
    expect(orch.hasCanvas('one')).toBe(false);
    const first = vi.fn();
    register('one', 0, { onDrawn: first });
    register('one', 1);
    expect(orch.hasCanvas('one')).toBe(true);
    orch.setViewport(shared());
    await settle();
    expect(draws()).toEqual([['one']]);
    expect(mockPool.renderChunks.mock.calls[0][0].globalPixelOffsets).toEqual([1000]);
    expect(first).not.toHaveBeenCalled();
    orch.unregisterCanvas('one');
    expect(orch.hasCanvas('one')).toBe(false);
  });

  it.each([
    ['another zoom', { samplesPerPixel: 20 }],
    ['another rate', { sampleRate: 44100 }],
  ])('%s draws each of them again', async (_, change) => {
    const { orch, mockPool, register } = setup();
    register('one', 0);
    orch.setViewport(shared());
    await settle();
    orch.setViewport({ ...shared(), ...change });
    await settle();
    expect(mockPool.computeFFT).toHaveBeenCalledTimes(2);
  });

  it('nor does an equal look, config or colour map by another object, draw any again', async () => {
    const { orch, mockPool, register } = setup();
    register('one', 0);
    orch.setViewport(shared());
    await settle();
    mockPool.abortGeneration.mockClear();
    orch.setConfig(ONE_BY_ONE);
    orch.setColorMap('viridis');
    orch.setTrackSettings('t', { config: ONE_BY_ONE, colorMap: 'viridis' });
    const ready = vi.fn();
    orch.addEventListener('viewport-ready', ({ detail }: CustomEventInit) => ready(detail));
    orch.setViewport(shared(50));
    await settle();
    // No new look: the event has the number it had.
    expect(ready.mock.calls).toEqual([[{ trackId: 't', generation: 1 }]]);
    expect(mockPool.computeFFT).toHaveBeenCalledTimes(1);
    expect(mockPool.abortGeneration).not.toHaveBeenCalled();
  });
});

describe('SpectrogramOrchestrator: a new look of one track', () => {
  it.each([
    ['another track', 'u', 0],
    ['its own', 't', 1],
  ])('while a draw of %s is under way', async (_, trackId, aborts) => {
    const { orch, mockPool, register, draws } = setup();
    let answer = () => {};
    mockPool.computeFFT.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve({ cacheKey: 'first' })))
    );
    register('one', 0);
    orch.registerClip({
      clipId: 'd',
      trackId: 'u',
      channelData: [new Float32Array(60_000)],
      sampleRate: 48000,
      offsetSamples: 0,
      durationSamples: 60_000,
    });
    register('two', 0, { clipId: 'd', trackId: 'u' });
    orch.setViewport(shared());
    await settle();
    mockPool.abortGeneration.mockClear();
    orch.setTrackSettings(trackId, { colorMap: 'magma' });
    await settle();
    expect(mockPool.abortGeneration).toHaveBeenCalledTimes(aborts);
    answer();
    await settle();
    expect(draws()).toEqual([['one'], ['two']]);
    expect(mockPool.computeFFT).toHaveBeenCalledTimes(2 + aborts);
  });

  it('tells of that track again, in a new generation, also with none of it near the view', async () => {
    const { orch, register } = setup();
    const ready: Array<[string, number]> = [];
    orch.addEventListener('viewport-ready', (e) => {
      const { trackId, generation } = (e as CustomEvent).detail;
      ready.push([trackId, generation]);
    });
    register('one', 0);
    register('far', 50, { trackId: 'u' });
    orch.setViewport(shared());
    await settle();
    expect(ready).toEqual([
      ['u', 1],
      ['t', 1],
    ]);
    ready.length = 0;
    orch.setTrackSettings('u', { colorMap: 'magma' });
    await settle();
    expect(ready).toEqual([['u', 2]]);
  });
});

it('a disposed orchestrator that waits for an idle page, or a hand-over, waits no more', async () => {
  const idle = vi.fn();
  vi.stubGlobal('requestIdleCallback', idle);
  const { orch, mockPool, register } = setup();
  register('far', 50);
  orch.setViewport(shared());
  await settle();
  expect(idle).toHaveBeenCalledTimes(1);
  orch.dispose();
  await settle();
  expect(mockPool.computeFFT).not.toHaveBeenCalled();

  const clear = vi.spyOn(globalThis, 'clearTimeout');
  const other = setup();
  other.mockPool.renderChunks.mockResolvedValue(undefined);
  other.register('near', 0);
  other.register('far', 1);
  other.orch.setViewport(shared());
  await settle(3);
  clear.mockClear();
  other.orch.dispose();
  expect(clear).toHaveBeenCalledTimes(1);
  await settle();
  expect(other.mockPool.computeFFT).toHaveBeenCalledTimes(1);
  vi.unstubAllGlobals();
});
