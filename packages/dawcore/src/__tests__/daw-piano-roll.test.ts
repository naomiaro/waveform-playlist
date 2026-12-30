import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import { DEFAULT_WAVE_HEIGHT } from '@waveform-playlist/core';
import type { DawPianoRollElement } from '../elements/daw-piano-roll';

let rafCallbacks: Array<(time: number) => void>;

function flushRaf() {
  const cbs = rafCallbacks.splice(0);
  cbs.forEach((cb) => cb(performance.now()));
}

beforeAll(async () => {
  await import('../elements/daw-piano-roll');
});

beforeEach(() => {
  rafCallbacks = [];
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn((cb: (time: number) => void) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    })
  );
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('devicePixelRatio', 1);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('DawPianoRollElement', () => {
  it('is registered as a custom element', () => {
    expect(customElements.get('daw-piano-roll')).toBeDefined();
  });

  it('uses Shadow DOM', () => {
    const el = document.createElement('daw-piano-roll') as any;
    document.body.appendChild(el);
    expect(el.shadowRoot).toBeTruthy();
    document.body.removeChild(el);
  });

  it('has default property values', () => {
    const el = document.createElement('daw-piano-roll') as any;
    expect(el.midiNotes).toEqual([]);
    expect(el.length).toBe(0);
    expect(el.waveHeight).toBe(DEFAULT_WAVE_HEIGHT);
    expect(el.pixelAtBeat).toBeUndefined();
  });

  it('renders chunked canvases based on length', async () => {
    const el = document.createElement('daw-piano-roll') as any;
    el.length = 2500; // 1000 + 1000 + 500 → 3 chunks
    document.body.appendChild(el);
    await el.updateComplete;
    flushRaf();

    const canvases = el.shadowRoot.querySelectorAll('canvas');
    expect(canvases.length).toBe(3);
    document.body.removeChild(el);
  });

  it('draws notes when midiNotes is set', async () => {
    const fillRect = vi.fn();
    const mockCtx = {
      clearRect: vi.fn(),
      resetTransform: vi.fn(),
      scale: vi.fn(),
      fillRect,
      beginPath: vi.fn(),
      roundRect: vi.fn(),
      fill: vi.fn(),
      fillStyle: '',
      globalAlpha: 1,
      imageSmoothingEnabled: false,
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx as any);

    const el = document.createElement('daw-piano-roll') as any;
    el.length = 1000;
    el.pixelAtBeat = (beat: number) => beat * 23;
    el.midiNotes = [
      { midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 },
      { midi: 64, name: 'E4', startBeat: 1, durationBeats: 1, velocity: 0.6 },
    ];
    document.body.appendChild(el);
    await el.updateComplete;
    flushRaf();

    expect(mockCtx.clearRect).toHaveBeenCalled();
    expect(mockCtx.fill).toHaveBeenCalledTimes(2); // one per note
    document.body.removeChild(el);
    vi.restoreAllMocks();
  });

  it('a selection alone draws nothing; with another change it draws', async () => {
    const clearRect = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      clearRect,
      resetTransform: vi.fn(),
      scale: vi.fn(),
    } as any);
    const el = document.createElement('daw-piano-roll') as any;
    el.length = 1000;
    document.body.appendChild(el);
    const settle = async () => {
      await el.updateComplete;
      flushRaf();
    };
    await settle();
    clearRect.mockClear();

    for (const selected of [true, false]) {
      el.selected = selected;
      await settle();
    }
    expect(clearRect).not.toHaveBeenCalled();

    // A resize clears the canvases, so it draws in the same update too.
    el.selected = true;
    el.requestUpdate('devicePixelRatio', 1);
    await settle();
    expect(clearRect).toHaveBeenCalledTimes(1);
    el.selected = false;
    el.waveHeight = 120;
    await settle();
    expect(clearRect).toHaveBeenCalledTimes(2);
    el.remove();
    vi.restoreAllMocks();
  });

  it('draws notes with square corners on a canvas without roundRect (#819)', async () => {
    const mockCtx = {
      clearRect: vi.fn(),
      resetTransform: vi.fn(),
      scale: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      fill: vi.fn(),
      fillStyle: '',
      globalAlpha: 1,
      imageSmoothingEnabled: false,
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx as unknown as CanvasRenderingContext2D
    );

    const el = document.createElement('daw-piano-roll') as DawPianoRollElement;
    el.length = 1000;
    el.pixelAtBeat = (beat) => beat * 50;
    el.midiNotes = [
      { midi: 60, name: 'C4', startBeat: 0.25, durationBeats: 0.5, velocity: 0.8 },
      { midi: 64, name: 'E4', startBeat: 1, durationBeats: 0.5, velocity: 0.6 },
    ];
    document.body.appendChild(el);
    await el.updateComplete;
    flushRaf();

    expect(mockCtx.rect.mock.calls.map(([x, , w]) => [x, w])).toEqual([
      [12.5, 25],
      [50, 25],
    ]);
    expect(mockCtx.fill).toHaveBeenCalledTimes(2);
    document.body.removeChild(el);
    vi.restoreAllMocks();
  });

  it('skips notes outside the visible chunk time range', async () => {
    const mockCtx = {
      clearRect: vi.fn(),
      resetTransform: vi.fn(),
      scale: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      roundRect: vi.fn(),
      fill: vi.fn(),
      fillStyle: '',
      globalAlpha: 1,
      imageSmoothingEnabled: false,
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx as any);

    const el = document.createElement('daw-piano-roll') as any;
    el.length = 1000;
    el.pixelAtBeat = (beat: number) => beat * 500;
    // At pixel 10000, past the 1000 of the clip
    el.midiNotes = [{ midi: 60, name: 'C4', startBeat: 20, durationBeats: 0.2, velocity: 0.5 }];
    document.body.appendChild(el);
    await el.updateComplete;
    flushRaf();

    expect(mockCtx.fill).not.toHaveBeenCalled();
    document.body.removeChild(el);
    vi.restoreAllMocks();
  });

  it('draws no notes without pixelAtBeat', async () => {
    const rect = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      ...{ clearRect: vi.fn(), resetTransform: vi.fn(), scale: vi.fn() },
      ...{ beginPath: vi.fn(), roundRect: rect, fill: vi.fn() },
    } as unknown as CanvasRenderingContext2D);
    const el = document.createElement('daw-piano-roll') as DawPianoRollElement;
    el.length = 1000;
    el.midiNotes = [{ midi: 60, name: 'C4', startBeat: 1, durationBeats: 1, velocity: 0.5 }];
    document.body.appendChild(el);
    await el.updateComplete;
    flushRaf();
    expect(rect).not.toHaveBeenCalled();
    el.pixelAtBeat = (beat) => beat * 50;
    await el.updateComplete;
    flushRaf();
    expect(rect).toHaveBeenCalledTimes(1);
    el.remove();
    vi.restoreAllMocks();
  });

  it('schedules a redraw when visibleStart/visibleEnd/originX change', async () => {
    const el = document.createElement('daw-piano-roll') as any;
    el.length = 2500;
    el.midiNotes = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 }];
    document.body.appendChild(el);

    await el.updateComplete;
    // Flush the initial willUpdate draw
    const initialCount = rafCallbacks.length;
    flushRaf();

    // Now scroll the viewport — should schedule another draw
    el.visibleStart = 1000;
    el.visibleEnd = 2000;
    await el.updateComplete;

    // updated() should have scheduled a new RAF for the viewport change
    expect(rafCallbacks.length).toBeGreaterThan(0);

    flushRaf();
    document.body.removeChild(el);

    // Suppress unused-variable warning
    void initialCount;
  });
});
