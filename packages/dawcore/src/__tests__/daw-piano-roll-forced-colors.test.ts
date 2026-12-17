// #1140: in forced colours the notes are drawn in CanvasText, solid: a canvas
// keeps its own colours, and a note faded by velocity (alpha 0.3 for the
// softest) would fall under 3:1 against the forced page colour.
import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import type { DawPianoRollElement } from '../elements/daw-piano-roll';
import type { MidiNoteData } from '@waveform-playlist/core';
import { forcedColors, restoreMatchMedia } from './helpers/forced-colors';

let rafCallbacks: Array<(time: number) => void>;

function flushRaf() {
  const cbs = rafCallbacks.splice(0);
  cbs.forEach((cb) => cb(performance.now()));
}

/** A 2D context that records the style and alpha each note is filled with. */
function recordingCtx() {
  const fills: Array<{ fillStyle: string; globalAlpha: number }> = [];
  const ctx: Record<string, unknown> = {
    fillStyle: '#000000',
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    clearRect: vi.fn(),
    resetTransform: vi.fn(),
    scale: vi.fn(),
    beginPath: vi.fn(),
    roundRect: vi.fn(),
    fill: () =>
      fills.push({ fillStyle: ctx.fillStyle as string, globalAlpha: ctx.globalAlpha as number }),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D
  );
  return fills;
}

const NOTES: MidiNoteData[] = [
  { midi: 60, name: 'C4', time: 0.1, duration: 0.2, velocity: 0.1 },
  { midi: 64, name: 'E4', time: 0.4, duration: 0.2, velocity: 0.9 },
];

beforeAll(async () => {
  await import('../elements/daw-piano-roll');
});

let el: DawPianoRollElement | null = null;

async function mountRoll(selected = false, themed = true) {
  el = document.createElement('daw-piano-roll') as DawPianoRollElement;
  if (themed) {
    el.style.setProperty('--daw-piano-roll-note-color', '#2a7070');
    el.style.setProperty('--daw-piano-roll-selected-note-color', '#3d9e9e');
  }
  Object.assign(el, { length: 100, samplesPerPixel: 480, sampleRate: 48000, selected });
  el.midiNotes = NOTES;
  document.body.appendChild(el);
  await el.updateComplete;
  flushRaf();
  return el;
}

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
  el?.remove();
  el = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreMatchMedia();
});

describe('DawPianoRollElement in forced colours', () => {
  for (const selected of [false, true]) {
    it(`draws every note in CanvasText, solid${selected ? ', selected' : ''}`, async () => {
      forcedColors(true);
      const fills = recordingCtx();
      await mountRoll(selected);
      expect(fills).toEqual([
        { fillStyle: 'CanvasText', globalAlpha: 1 },
        { fillStyle: 'CanvasText', globalAlpha: 1 },
      ]);
    });
  }

  it('keeps the note colour and the velocity without forced colours', async () => {
    forcedColors(false);
    const fills = recordingCtx();
    await mountRoll();
    expect(fills.map((f) => f.fillStyle)).toEqual(['#2a7070', '#2a7070']);
    expect(fills[0].globalAlpha).toBeCloseTo(0.37);
  });

  it('redraws when forced colours turn on and off', async () => {
    const setForced = forcedColors(false);
    const fills = recordingCtx();
    const roll = await mountRoll();
    setForced(true);
    await roll.updateComplete;
    flushRaf();
    expect(fills.slice(2)).toEqual([
      { fillStyle: 'CanvasText', globalAlpha: 1 },
      { fillStyle: 'CanvasText', globalAlpha: 1 },
    ]);
    setForced(false);
    await roll.updateComplete;
    flushRaf();
    expect(fills.slice(4).map((f) => f.fillStyle)).toEqual(['#2a7070', '#2a7070']);
  });
});

describe('DawPianoRollElement default note colours', () => {
  for (const selected of [false, true]) {
    it(`draws a page without the properties in the default${selected ? ' selected' : ''} note colour`, async () => {
      forcedColors(false);
      const { CANVAS_THEME_DEFAULTS } = await import('../styles/theme');
      const fills = recordingCtx();
      await mountRoll(selected, false);
      const expected = selected
        ? CANVAS_THEME_DEFAULTS['--daw-piano-roll-selected-note-color']
        : CANVAS_THEME_DEFAULTS['--daw-piano-roll-note-color'];
      expect(fills.map((f) => f.fillStyle)).toEqual([expected, expected]);
    });
  }
});
