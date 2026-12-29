import type { DawEditorElement } from '../elements/daw-editor';
import type { DawGridElement } from '../elements/daw-grid';
import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import { evenBars } from './helpers/even-bars';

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
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no fetch in grid tests')));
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
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    mockCtx as unknown as CanvasRenderingContext2D
  );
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
    setTracks: vi.fn(),
    updateTrack: vi.fn(),
    setMusicalTime: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    init: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn(),
    isPlaying: vi.fn().mockReturnValue(false),
  };
}

const NOTES = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 }];

/** The editor's private members these tests read. */
interface EditorProbe {
  _totalWidth: number;
  _emptyGridHeight: number;
  _viewport: { rendersOnHeightChange(): boolean };
  _getOrderedTracks(): Array<[string]>;
}
const probe = (editor: DawEditorElement) => editor as unknown as EditorProbe;

async function makeEditor(trackCount: number, attrs: Record<string, string> = {}) {
  const editor = document.createElement('daw-editor') as DawEditorElement;
  editor.adapter = makeMockAdapter() as unknown as DawEditorElement['adapter'];
  for (const [k, v] of Object.entries(attrs)) editor.setAttribute(k, v);
  document.body.appendChild(editor);
  for (let i = 0; i < trackCount; i++) {
    await editor.addTrack({ name: `T${i}`, midi: { notes: NOTES } });
  }
  await editor.updateComplete;
  return editor;
}

const gridOf = (editor: DawEditorElement) =>
  editor.shadowRoot!.querySelector('daw-grid') as DawGridElement | null;
const timelineOf = (editor: DawEditorElement) =>
  editor.shadowRoot!.querySelector('.timeline') as HTMLElement;
const styleText = (editor: DawEditorElement) =>
  (editor.constructor as unknown as { styles: Array<{ cssText?: string }> }).styles
    .map((s) => s.cssText ?? String(s))
    .join('\n');

describe('<daw-editor> grid', () => {
  it('renders no <daw-grid> without grid, in either mode', async () => {
    for (const attrs of [{}, { 'scale-mode': 'beats' }] as Array<Record<string, string>>) {
      const editor = await makeEditor(1, attrs);
      expect(gridOf(editor)).toBeNull();
      expect(timelineOf(editor).classList.contains('grid-drawn')).toBe(false);
      editor.remove();
    }
  });

  it("renders <daw-grid> with grid in time mode, with the ruler's width", async () => {
    const editor = await makeEditor(1, { timescale: '', grid: '' });
    const grid = gridOf(editor)!;
    expect(grid).not.toBeNull();
    expect(grid.scaleMode).toBe('temporal');
    expect(grid.length).toBe(probe(editor)._totalWidth);
    expect(grid.axis.samplesPerPixel).toBe(editor.samplesPerPixel);
    expect(grid.axis.sampleRate).toBe(editor.effectiveSampleRate);
    expect(timelineOf(editor).classList.contains('grid-drawn')).toBe(true);
    editor.remove();
  });

  it('renders <daw-grid> with grid in beats mode', async () => {
    const editor = await makeEditor(1, { grid: '' });
    Object.assign(editor, evenBars());
    await editor.updateComplete;
    expect(gridOf(editor)!.scaleMode).toBe('beats');
    expect(timelineOf(editor).classList.contains('grid-drawn')).toBe(true);
    editor.remove();
  });

  it('rows are transparent only while the grid is drawn', async () => {
    const editor = await makeEditor(1, { 'scale-mode': 'beats' });
    const css = styleText(editor);
    expect(css).toMatch(/\.timeline\.grid-drawn\s+\.track-row\s*\{\s*background:\s*transparent/);
    expect(css).not.toMatch(/:host\(\[scale-mode='beats'\]\)\s*\.track-row/);
    expect(timelineOf(editor).classList.contains('grid-drawn')).toBe(false);
    editor.setAttribute('grid', '');
    await editor.updateComplete;
    expect(timelineOf(editor).classList.contains('grid-drawn')).toBe(true);
    editor.setAttribute('scale-mode', 'temporal');
    await editor.updateComplete;
    expect(timelineOf(editor).classList.contains('grid-drawn')).toBe(true);
    editor.removeAttribute('grid');
    await editor.updateComplete;
    expect(timelineOf(editor).classList.contains('grid-drawn')).toBe(false);
    editor.remove();
  });

  it('the selected row takes --daw-grid-selected-row-background over the grid', async () => {
    const editor = await makeEditor(2, { grid: '' });
    expect(styleText(editor)).toMatch(
      /\.timeline\.grid-drawn\s+\.track-row\[data-track-drag-source\]\s*\{\s*background:\s*var\(--daw-grid-selected-row-background,\s*rgba\(99, 199, 95, 0\.08\)\)/
    );
    const ids = probe(editor)
      ._getOrderedTracks()
      .map((t) => t[0]);
    editor.selectedTrackId = ids[1];
    await editor.updateComplete;
    let selected = [...editor.shadowRoot!.querySelectorAll('.track-row.selected')];
    expect(selected).toHaveLength(1);
    editor.selectedTrackId = ids[0];
    await editor.updateComplete;
    selected = [...editor.shadowRoot!.querySelectorAll('.track-row.selected')];
    expect(selected).toHaveLength(1);
    expect(selected[0]).toBe(editor.shadowRoot!.querySelectorAll('.track-row')[0]);
    editor.remove();
  });

  it('a track being dragged keeps its tint over the grid', async () => {
    const editor = await makeEditor(1, { grid: '' });
    expect(styleText(editor)).toMatch(
      /\.timeline\.grid-drawn\s+\.track-row\.selected,\s*\.timeline\.grid-drawn\s+\.track-row\[data-track-drag-source\]\s*\{/
    );
    editor.remove();
  });

  it('the empty grid follows the area height in time mode too', async () => {
    const editor = await makeEditor(0, { grid: '' });
    editor.requestUpdate();
    await editor.updateComplete;
    expect(gridOf(editor)!.height).toBe(probe(editor)._emptyGridHeight);
    expect(probe(editor)._viewport.rendersOnHeightChange()).toBe(true);
    editor.removeAttribute('grid');
    await editor.updateComplete;
    expect(probe(editor)._viewport.rendersOnHeightChange()).toBe(false);
    editor.remove();
  });
});
