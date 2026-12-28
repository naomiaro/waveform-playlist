import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import type { DawRulerElement } from '../elements/daw-ruler';
import { DEFAULT_TIMESCALE_HEIGHT } from '@waveform-playlist/core';

beforeAll(async () => {
  // Register all elements before template cloning (happy-dom 20 upgrades
  // cloned elements only if the class is defined first).
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
  await import('../elements/daw-piano-roll');
  await import('../elements/daw-ruler');
  await import('../elements/daw-grid');
});

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no fetch in layout tests')));
  // happy-dom canvas getContext returns null — ruler/grid/piano-roll drawing needs a mock.
  const mockCtx = {
    clearRect: vi.fn(),
    resetTransform: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    clip: vi.fn(),
    rect: vi.fn(),
    scale: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    setLineDash: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    fillText: vi.fn(),
    roundRect: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textBaseline: '',
    globalAlpha: 1,
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx as any);
});

afterEach(() => {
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
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    getCurrentTime: vi.fn().mockReturnValue(0),
    init: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn(),
    isPlaying: vi.fn().mockReturnValue(false),
  };
}

const NOTES = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 }];

async function makeEditor(trackCount: number, attrs: Record<string, string> = {}) {
  const editor = document.createElement('daw-editor') as any;
  editor.adapter = makeMockAdapter();
  for (const [k, v] of Object.entries(attrs)) editor.setAttribute(k, v);
  document.body.appendChild(editor);
  for (let i = 0; i < trackCount; i++) {
    await editor.addTrack({ name: `T${i}`, midi: { notes: NOTES } });
  }
  await editor.updateComplete;
  return editor;
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

describe('<daw-editor> frozen-panes layout', () => {
  it('renders the ruler in the header band, not inside the timeline', async () => {
    const editor = await makeEditor(1, { timescale: '' });
    const sr = editor.shadowRoot!;
    expect(sr.querySelector('.header-row .ruler-viewport .ruler-content daw-ruler')).not.toBeNull();
    expect(sr.querySelector('.timeline daw-ruler')).toBeNull();
    editor.remove();
  });

  it("draws the band and the ruler at core's timescale height, as React's strip", async () => {
    const editor = await makeEditor(1, { timescale: '' });
    const sr = editor.shadowRoot!;
    const ruler = sr.querySelector('daw-ruler') as DawRulerElement;
    expect(ruler.rulerHeight).toBe(DEFAULT_TIMESCALE_HEIGHT);
    expect((sr.querySelector('.header-row') as HTMLElement).style.height).toBe(
      `${DEFAULT_TIMESCALE_HEIGHT}px`
    );
    editor.remove();
  });

  it("gives the ruler the viewport's visible range (#490)", async () => {
    const editor = await makeEditor(1, { timescale: '' });
    const ruler = editor.shadowRoot!.querySelector('daw-ruler') as DawRulerElement;
    expect(ruler.visibleStart).toBe(editor._viewport.visibleStart);
    expect(ruler.visibleEnd).toBe(editor._viewport.visibleEnd);

    editor._viewport.visibleStart = 4000;
    editor._viewport.visibleEnd = 6500;
    editor.requestUpdate();
    await editor.updateComplete;
    expect(ruler.visibleStart).toBe(4000);
    expect(ruler.visibleEnd).toBe(6500);
    editor.remove();
  });

  it('renders no header band when timescale is off', async () => {
    const editor = await makeEditor(1);
    expect(editor.shadowRoot!.querySelector('.header-row')).toBeNull();
    editor.remove();
  });

  it('renders the ruler gap with and without tracks: the controls column is always there (#851)', async () => {
    const editor = await makeEditor(1, { timescale: '' });
    expect(editor.shadowRoot!.querySelector('.header-row .ruler-gap')).not.toBeNull();
    editor.remove();

    const empty = document.createElement('daw-editor') as any;
    empty.adapter = makeMockAdapter();
    empty.setAttribute('timescale', '');
    empty.setAttribute('scale-mode', 'beats');
    document.body.appendChild(empty);
    await empty.updateComplete;
    expect(empty.shadowRoot!.querySelector('.header-row')).not.toBeNull();
    expect(empty.shadowRoot!.querySelector('.header-row .ruler-gap')).not.toBeNull();
    empty.remove();
  });

  it('has no legacy spacer div — controls column starts with a track row', async () => {
    const editor = await makeEditor(2, { timescale: '' });
    const col = editor.shadowRoot!.querySelector('.controls-column')!;
    // Each track row is a .controls-row wrapper holding the strip (#484).
    expect(col.firstElementChild?.className).toBe('controls-row');
    expect(col.firstElementChild?.firstElementChild?.tagName.toLowerCase()).toBe(
      'daw-track-controls'
    );
    editor.remove();
  });

  it('nests the controls column inside a clipped viewport', async () => {
    const editor = await makeEditor(1);
    expect(
      editor.shadowRoot!.querySelector('.controls-viewport > .controls-column')
    ).not.toBeNull();
    editor.remove();
  });

  it('gives controls and track rows identical inline heights', async () => {
    const editor = await makeEditor(3, { timescale: '' });
    const sr = editor.shadowRoot!;
    // The height is on the .controls-row wrapper; the strip fills it (#484).
    const controls = [...sr.querySelectorAll('.controls-row')] as HTMLElement[];
    const rows = [...sr.querySelectorAll('.track-row')] as HTMLElement[];
    expect(controls).toHaveLength(3);
    expect(rows).toHaveLength(3);
    controls.forEach((c, i) => {
      expect(c.style.height).not.toBe('');
      expect(c.style.height).toBe(rows[i].style.height);
    });
    editor.remove();
  });

  it('sizes the beats grid as the exact sum of track heights (no +1), at top 0', async () => {
    const editor = await makeEditor(2, { timescale: '', 'scale-mode': 'beats', grid: '' });
    const sr = editor.shadowRoot!;
    const grid = sr.querySelector('daw-grid') as any;
    expect(grid).not.toBeNull();
    const rows = [...sr.querySelectorAll('.track-row')] as HTMLElement[];
    const expected = rows.reduce((s, r) => s + parseFloat(r.style.height), 0);
    expect(grid.height).toBe(expected);
    expect(grid.style.top).toBe('0px');
    editor.remove();
  });

  it('declares border-box track rows and a both-axes scroll area in static styles', async () => {
    const editor = await makeEditor(0);
    const cssText = (editor.constructor as any).styles
      .map((s: any) => s.cssText ?? String(s))
      .join('\n');
    expect(cssText).toMatch(/\.track-row\s*\{[^}]*box-sizing:\s*border-box/);
    expect(cssText).toMatch(/\.scroll-area\s*\{[^}]*overflow:\s*auto/);
    expect(cssText).toMatch(/\.scroll-area\s*\{[^}]*overflow-anchor:\s*none/);
    editor.remove();
  });

  it('syncs ruler and controls transforms when the scroll-area scrolls', async () => {
    const editor = await makeEditor(2, { timescale: '' });
    // Wait for the ScrollSyncController's rAF-deferred _attach to run
    await nextFrame();
    const sr = editor.shadowRoot!;
    const sa = sr.querySelector('.scroll-area') as HTMLElement;
    sa.scrollLeft = 120;
    sa.scrollTop = 45;
    sa.dispatchEvent(new Event('scroll'));
    expect((sr.querySelector('.ruler-content') as HTMLElement).style.transform).toBe(
      'translate3d(-120px, 0, 0)'
    );
    expect((sr.querySelector('.controls-column') as HTMLElement).style.transform).toBe(
      'translate3d(0, -45px, 0)'
    );
    editor.remove();
  });

  it('forwards wheel over the controls viewport to the scroll area', async () => {
    const editor = await makeEditor(2, { timescale: '' });
    await nextFrame();
    const sr = editor.shadowRoot!;
    const sa = sr.querySelector('.scroll-area') as HTMLElement;
    const wheel = new WheelEvent('wheel', { deltaY: 50, cancelable: true });
    sr.querySelector('.controls-viewport')!.dispatchEvent(wheel);
    expect(sa.scrollTop).toBe(50);
    expect(wheel.defaultPrevented).toBe(true);
    editor.remove();
  });

  it('dispatches daw-seek from a pointerdown on the ruler viewport', async () => {
    const editor = await makeEditor(1, { timescale: '' });
    await nextFrame();
    const sr = editor.shadowRoot!;
    const timeline = sr.querySelector('.timeline') as HTMLElement;
    vi.spyOn(timeline, 'getBoundingClientRect').mockReturnValue({
      top: 30,
      bottom: 130,
      left: 0,
      right: 500,
      width: 500,
      height: 100,
      x: 0,
      y: 30,
      toJSON: () => ({}),
    } as DOMRect);
    (timeline as any).setPointerCapture = vi.fn();
    (timeline as any).releasePointerCapture = vi.fn();

    let seekTime: number | null = null;
    editor.addEventListener('daw-seek', (e: any) => {
      seekTime = e.detail.time;
    });

    const rv = sr.querySelector('.ruler-viewport') as HTMLElement;
    rv.dispatchEvent(
      new PointerEvent('pointerdown', {
        clientX: 100,
        clientY: 15,
        isPrimary: true,
        bubbles: true,
        composed: true,
      })
    );
    // A non-drag pointerdown emits seek on pointerup
    timeline.dispatchEvent(
      new PointerEvent('pointerup', { clientX: 100, clientY: 15, bubbles: true })
    );

    expect(seekTime).not.toBeNull();
    // px=100, spp=editor.samplesPerPixel, sr=48000 → time = (100 * spp) / 48000
    expect(seekTime!).toBeCloseTo((100 * editor.samplesPerPixel) / 48000, 5);
    editor.remove();
  });
});
