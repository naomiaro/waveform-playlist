// #699: PianoRollChannel and TimeScale redrew every mounted canvas chunk whenever
// the set of visible chunks changed. Like Channel, they now stamp each canvas
// with the parameters it was drawn with and skip the ones that are current.
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render as rtlRender, cleanup, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { DEFAULT_TIMESCALE_HEIGHT, type MidiNoteData } from '@waveform-playlist/core';

// The tests control the visible set directly to simulate scrolling.
let visibleChunks: number[] = [];
vi.mock('../contexts/ScrollViewport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../contexts/ScrollViewport')>()),
  useVisibleChunkIndices: () => visibleChunks,
}));

import { PianoRollChannel } from '../components/PianoRollChannel';
import { SmartChannel } from '../components/SmartChannel';
import { StyledTimeScale, type RulerTick } from '../components/TimeScale';
import { SmartScale } from '../components/SmartScale';
import { defaultTheme } from '../wfpl-theme';
import { WaveformViewInfoContext, useWaveformViewInfo } from '../contexts/WaveformViewInfo';
import { SongBeats } from './helpers/songBeats';
import { forcedColors, removeMatchMedia } from './helpers/forcedColors';
import { evenTime } from './helpers/evenTime';

// TimeScale reads its tick colour from the theme.
const Themed: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <ThemeProvider theme={defaultTheme}>{children}</ThemeProvider>
);
const render = (ui: React.ReactElement) => rtlRender(ui, { wrapper: Themed });

interface Fill {
  rect: [number, number, number, number];
  fillStyle: unknown;
  globalAlpha: number;
}

interface ChunkLog {
  clears: number;
  fillRects: Array<[number, number, number, number]>;
  /** Each fillRect with the fill style and alpha it was drawn with. */
  fills: Fill[];
  roundRects: number;
}

/** Draw calls per chunk index (the canvas's data-index). */
let log: Map<number, ChunkLog>;

function chunkLog(canvas: HTMLCanvasElement): ChunkLog {
  const index = Number(canvas.dataset.index);
  let entry = log.get(index);
  if (!entry) {
    entry = { clears: 0, fillRects: [], fills: [], roundRects: 0 };
    log.set(index, entry);
  }
  return entry;
}

beforeEach(() => {
  log = new Map();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement
  ) {
    const entry = chunkLog(this);
    // The state a fillRect reads: what the component set last.
    const state = { fillStyle: '#000000' as unknown, globalAlpha: 1, imageSmoothingEnabled: true };
    return Object.assign(state, {
      resetTransform() {},
      scale() {},
      beginPath() {},
      fill() {},
      clearRect() {
        entry.clears++;
      },
      fillRect(x: number, y: number, w: number, h: number) {
        entry.fillRects.push([x, y, w, h]);
        entry.fills.push({
          rect: [x, y, w, h],
          fillStyle: state.fillStyle,
          globalAlpha: state.globalAlpha,
        });
      },
      roundRect() {
        entry.roundRects++;
      },
    }) as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  // jsdom has no matchMedia: remove the one a forced-colours test installed.
  removeMatchMedia();
});

const clears = () =>
  Object.fromEntries([...log.entries()].sort(([a], [b]) => a - b).map(([i, e]) => [i, e.clears]));

const NOTES: MidiNoteData[] = [
  { midi: 60, name: 'C4', startBeat: 0.5, durationBeats: 0.5, velocity: 0.8 },
  { midi: 64, name: 'E4', startBeat: 25, durationBeats: 0.5, velocity: 0.8 },
  { midi: 67, name: 'G4', startBeat: 45, durationBeats: 0.5, velocity: 0.8 },
];

// 48 px per beat: chunk 0 = beats 0..20.8, chunk 1 = ..41.7, chunk 2 = ..62.5
const pianoProps = {
  index: 0,
  midiNotes: NOTES,
  length: 3000,
  waveHeight: 80,
  devicePixelRatio: 1,
  pixelAtBeat: (beat: number) => beat * 48,
};

describe('PianoRollChannel', () => {
  it('draws only the chunk that scrolled into view', () => {
    visibleChunks = [0, 1];
    const { rerender } = render(<PianoRollChannel {...pianoProps} />);
    expect(clears()).toEqual({ 0: 1, 1: 1 });

    visibleChunks = [1, 2];
    rerender(<PianoRollChannel {...pianoProps} />);
    expect(clears()).toEqual({ 0: 1, 1: 1, 2: 1 });
    expect(log.get(2)!.roundRects).toBe(1);
  });

  it('redraws every chunk when a drawing parameter changes', () => {
    visibleChunks = [0, 1];
    const { rerender } = render(<PianoRollChannel {...pianoProps} />);

    rerender(<PianoRollChannel {...pianoProps} noteColor="#123456" />);
    expect(clears()).toEqual({ 0: 2, 1: 2 });

    rerender(
      <PianoRollChannel {...pianoProps} noteColor="#123456" pixelAtBeat={(beat) => beat * 96} />
    );
    expect(clears()).toEqual({ 0: 3, 1: 3 });
  });

  it('redraws when the height changes (resizing a canvas clears it)', () => {
    visibleChunks = [0, 1];
    const { rerender } = render(<PianoRollChannel {...pianoProps} />);
    rerender(<PianoRollChannel {...pianoProps} waveHeight={120} />);
    expect(clears()).toEqual({ 0: 2, 1: 2 });
  });

  it('redraws when the notes are replaced, even by an equal list', () => {
    visibleChunks = [0];
    const { rerender } = render(<PianoRollChannel {...pianoProps} />);
    rerender(<PianoRollChannel {...pianoProps} midiNotes={[...NOTES]} />);
    expect(clears()).toEqual({ 0: 2 });
  });

  it('draws a note widened to 2 pixels on both canvases it reaches', () => {
    visibleChunks = [0, 1, 2];
    // A tenth of a pixel wide, at pixel 999.4: its second pixel is on the next canvas.
    const view = { pixelAtBeat: (beat: number) => beat * 100 };
    const [note] = NOTES;
    const midiNotes = [{ ...note, startBeat: 9.994, durationBeats: 0.001 }];
    render(<PianoRollChannel {...pianoProps} {...view} midiNotes={midiNotes} />);
    expect([0, 1, 2].map((i) => log.get(i)!.roundRects)).toEqual([1, 1, 0]);
  });

  it('does not redraw on a re-render with the same props', () => {
    visibleChunks = [0, 1];
    const { rerender } = render(<PianoRollChannel {...pianoProps} />);
    rerender(<PianoRollChannel {...pianoProps} />);
    expect(clears()).toEqual({ 0: 1, 1: 1 });
  });
});

describe('SmartChannel draws a piano roll for a clip with notes', () => {
  const base = { index: 0, data: new Int8Array(0), bits: 8 as const, length: 500 };
  // One array for all renders: a new array is a new drawing.
  const noNotes: MidiNoteData[] = [];

  it('does not redraw on re-render while the note list keeps its identity', () => {
    visibleChunks = [0];
    const props = { ...base, midiNotes: noNotes };
    const { container, rerender } = render(<SmartChannel {...props} />);
    rerender(<SmartChannel {...props} />);
    rerender(<SmartChannel {...props} />);
    expect(container.querySelector('[data-piano-roll]')).not.toBeNull();
    expect(clears()).toEqual({ 0: 1 });
  });

  it('whatever the render mode, and an empty note list is still a MIDI clip', () => {
    visibleChunks = [0];
    for (const renderMode of ['waveform', 'spectrogram', 'both'] as const) {
      const { container, unmount } = render(
        <SmartChannel {...base} renderMode={renderMode} midiNotes={noNotes} />
      );
      expect(container.querySelector('[data-piano-roll]')).not.toBeNull();
      unmount();
    }
  });

  it('also when the spectrogram props are present: notes win over a spectrogram mode', () => {
    visibleChunks = [0];
    const register = vi.fn();
    for (const renderMode of ['spectrogram', 'both'] as const) {
      const { container, unmount } = render(
        <SmartChannel
          {...base}
          renderMode={renderMode}
          midiNotes={noNotes}
          spectrogramClipId="clip-1"
          spectrogramOnCanvasRegister={register}
          spectrogramOnCanvasUnregister={vi.fn()}
        />
      );
      expect(container.querySelector('[data-piano-roll]')).not.toBeNull();
      unmount();
    }
    expect(register).not.toHaveBeenCalled();
  });

  it('notes without their place are not drawn, and a development build says so', () => {
    visibleChunks = [0];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { rerender } = render(<SmartChannel {...base} midiNotes={NOTES} />);
    expect(log.get(0)!.roundRects).toBe(0);
    rerender(<SmartChannel {...base} midiNotes={[...NOTES]} />);
    expect(warn.mock.calls.map(String)).toEqual([expect.stringContaining('pixelAtBeat')]);

    rerender(<SmartChannel {...base} midiNotes={NOTES} pixelAtBeat={pianoProps.pixelAtBeat} />);
    expect(log.get(0)!.roundRects).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a clip without notes is not a piano roll, and null is not notes', () => {
    visibleChunks = [0];
    const { container, unmount } = render(<SmartChannel {...base} />);
    expect(container.querySelector('[data-piano-roll]')).toBeNull();
    unmount();
    // Plain-JS data: core's clipKind reads a null midiNotes as an audio clip.
    const nullNotes = null as unknown as MidiNoteData[];
    const second = render(<SmartChannel {...base} midiNotes={nullNotes} />);
    expect(second.container.querySelector('[data-piano-roll]')).toBeNull();
  });
});

// The context's default value, read once through the hook.
let viewInfoDefaults: ReturnType<typeof useWaveformViewInfo>;
const CaptureDefaults: React.FC = () => {
  viewInfoDefaults = useWaveformViewInfo();
  return null;
};

/** The ticks of `ticks` in chunk `i`, as SmartScale hands them to TimeScale. */
const byChunk =
  (ticks: ReadonlyArray<RulerTick>) =>
  (i: number): ReadonlyArray<RulerTick> =>
    ticks.filter((t) => t.pixel >= i * 1000 && t.pixel < (i + 1) * 1000);

/** One label element per chunk, naming the chunk. */
const chunkLabels =
  (prefix = 'chunk') =>
  (i: number): React.ReactNode => <span>{`${prefix} ${i}`}</span>;

// The default view's timescale is core's DEFAULT_TIMESCALE_HEIGHT (30 px): a
// major tick is that high, a minor half, a minorMinor a quarter, all from
// the bottom.
const H = DEFAULT_TIMESCALE_HEIGHT;

describe('TimeScale', () => {
  beforeEach(() => {
    rtlRender(<CaptureDefaults />);
    cleanup();
  });

  const TICKS: RulerTick[] = [
    { pixel: 0, type: 'major' },
    { pixel: 500, type: 'minor' },
    { pixel: 1000, type: 'major' },
    { pixel: 1250, type: 'minorMinor' },
    { pixel: 2999, type: 'minor' },
  ];
  const chunkTicks = byChunk(TICKS);
  const renderLabels = chunkLabels();

  /** Every fill of a chunk. */
  const tickRects = (i: number) => log.get(i)!.fillRects;

  it('draws each tick in its own chunk, at the chunk-local x, at the height of its tier, and nothing else', () => {
    visibleChunks = [0, 1, 2];
    render(
      <StyledTimeScale widthX={3000} chunkTicks={chunkTicks} renderChunkLabels={renderLabels} />
    );

    expect(tickRects(0)).toEqual([
      [0, 0, 1, H],
      [500, H - H / 2, 1, H / 2],
    ]);
    expect(tickRects(1)).toEqual([
      [0, 0, 1, H],
      [250, H - H / 4, 1, H / 4],
    ]);
    expect(tickRects(2)).toEqual([[999, H - H / 2, 1, H / 2]]);
  });

  it('asks for the ticks and the labels of the visible chunks only', () => {
    visibleChunks = [1, 2];
    const asked: number[] = [];
    const labelled: number[] = [];
    render(
      <StyledTimeScale
        widthX={3000}
        chunkTicks={(i) => {
          asked.push(i);
          return chunkTicks(i);
        }}
        renderChunkLabels={(i) => {
          labelled.push(i);
          return renderLabels(i);
        }}
      />
    );
    expect([...new Set(asked)].sort()).toEqual([1, 2]);
    expect([...new Set(labelled)].sort()).toEqual([1, 2]);
    expect(screen.getByText('chunk 1')).toBeDefined();
    expect(screen.getByText('chunk 2')).toBeDefined();
    expect(screen.queryByText('chunk 0')).toBeNull();
  });

  it('draws only the chunk that scrolled into view', () => {
    visibleChunks = [0, 1];
    const scale = (
      <StyledTimeScale widthX={3000} chunkTicks={chunkTicks} renderChunkLabels={renderLabels} />
    );
    const { rerender } = render(scale);
    expect(clears()).toEqual({ 0: 1, 1: 1 });

    visibleChunks = [1, 2];
    rerender(
      <StyledTimeScale widthX={3000} chunkTicks={chunkTicks} renderChunkLabels={renderLabels} />
    );
    expect(clears()).toEqual({ 0: 1, 1: 1, 2: 1 });
  });

  it('does not redraw when only the labels change', () => {
    visibleChunks = [0, 1];
    const { rerender } = render(
      <StyledTimeScale widthX={3000} chunkTicks={chunkTicks} renderChunkLabels={chunkLabels('a')} />
    );
    rerender(
      <StyledTimeScale widthX={3000} chunkTicks={chunkTicks} renderChunkLabels={chunkLabels('b')} />
    );

    expect(screen.getByText('b 1')).toBeDefined();
    expect(clears()).toEqual({ 0: 1, 1: 1 });
  });

  it('redraws when the width changes (resizing a canvas clears it)', () => {
    visibleChunks = [0];
    const { rerender } = render(
      <StyledTimeScale widthX={3000} chunkTicks={chunkTicks} renderChunkLabels={renderLabels} />
    );
    rerender(
      <StyledTimeScale widthX={800} chunkTicks={chunkTicks} renderChunkLabels={renderLabels} />
    );
    expect(clears()).toEqual({ 0: 2 });
  });

  it('redraws when the scale height or any of the three colours changes', () => {
    visibleChunks = [0];
    const scale = (timeScaleHeight: number, colours: Partial<typeof defaultTheme>) => (
      <ThemeProvider theme={{ ...defaultTheme, timeColor: '#000', ...colours }}>
        <WaveformViewInfoContext value={{ ...viewInfoDefaults, timeScaleHeight }}>
          <StyledTimeScale widthX={3000} chunkTicks={chunkTicks} renderChunkLabels={renderLabels} />
        </WaveformViewInfoContext>
      </ThemeProvider>
    );
    const { rerender } = render(scale(15, {}));
    rerender(scale(15, {}));
    expect(clears()).toEqual({ 0: 1 });

    rerender(scale(30, {}));
    expect(clears()).toEqual({ 0: 2 });

    rerender(scale(30, { timeColor: '#fff' }));
    expect(clears()).toEqual({ 0: 3 });

    rerender(scale(30, { timeColor: '#fff', timeMinorTickColor: '#888' }));
    expect(clears()).toEqual({ 0: 4 });

    rerender(
      scale(30, { timeColor: '#fff', timeMinorTickColor: '#888', timeMinorLabelColor: '#999' })
    );
    expect(clears()).toEqual({ 0: 5 });
  });

  it('redraws when the tick function is replaced, even by one giving the same ticks', () => {
    visibleChunks = [0];
    const { rerender } = render(
      <StyledTimeScale widthX={3000} chunkTicks={chunkTicks} renderChunkLabels={renderLabels} />
    );
    rerender(
      <StyledTimeScale widthX={3000} chunkTicks={byChunk(TICKS)} renderChunkLabels={renderLabels} />
    );
    expect(clears()).toEqual({ 0: 2 });
  });

  it('draws majors in timeColor, minors in it at 60 % when timeMinorTickColor is unset', () => {
    visibleChunks = [0];
    render(
      <StyledTimeScale widthX={3000} chunkTicks={chunkTicks} renderChunkLabels={renderLabels} />
    );
    const fills = log.get(0)!.fills;
    const major = fills.find(({ rect }) => rect[0] === 0 && rect[3] === H)!;
    const minor = fills.find(({ rect }) => rect[0] === 500)!;
    expect(major).toMatchObject({ fillStyle: defaultTheme.timeColor, globalAlpha: 1 });
    expect(minor).toMatchObject({ fillStyle: defaultTheme.timeColor, globalAlpha: 0.6 });
  });

  it('draws minors in timeMinorTickColor, solid, when it is set', () => {
    visibleChunks = [1];
    render(
      <ThemeProvider theme={{ ...defaultTheme, timeMinorTickColor: '#00ff00' }}>
        <StyledTimeScale widthX={3000} chunkTicks={chunkTicks} renderChunkLabels={renderLabels} />
      </ThemeProvider>
    );
    const fills = log.get(1)!.fills;
    const minorMinor = fills.find(({ rect }) => rect[0] === 250)!;
    const major = fills.find(({ rect }) => rect[0] === 0 && rect[3] === H)!;
    expect(minorMinor).toMatchObject({ fillStyle: '#00ff00', globalAlpha: 1 });
    expect(major).toMatchObject({ fillStyle: defaultTheme.timeColor, globalAlpha: 1 });
  });

  it('in forced colours draws every tier in CanvasText, solid', () => {
    forcedColors(true);
    visibleChunks = [0, 1];
    render(
      <ThemeProvider theme={{ ...defaultTheme, timeMinorTickColor: '#00ff00' }}>
        <StyledTimeScale widthX={3000} chunkTicks={chunkTicks} renderChunkLabels={renderLabels} />
      </ThemeProvider>
    );
    const fills = [...log.get(0)!.fills, ...log.get(1)!.fills];
    // Two majors, a minor and a minorMinor.
    expect(fills).toHaveLength(4);
    for (const fill of fills) {
      expect(fill).toMatchObject({ fillStyle: 'CanvasText', globalAlpha: 1 });
    }
  });

  it('redraws in CanvasText when forced colours turn on, and in the theme when they turn off', () => {
    const setForced = forcedColors(false);
    visibleChunks = [0];
    render(
      <StyledTimeScale widthX={3000} chunkTicks={chunkTicks} renderChunkLabels={renderLabels} />
    );
    const minorFill = () =>
      log
        .get(0)!
        .fills.filter(({ rect }) => rect[0] === 500)
        .slice(-1)[0];
    expect(minorFill()).toMatchObject({ fillStyle: defaultTheme.timeColor, globalAlpha: 0.6 });

    setForced(true);
    expect(clears()).toEqual({ 0: 2 });
    expect(minorFill()).toMatchObject({ fillStyle: 'CanvasText', globalAlpha: 1 });

    setForced(false);
    expect(clears()).toEqual({ 0: 3 });
    expect(minorFill()).toMatchObject({ fillStyle: defaultTheme.timeColor, globalAlpha: 0.6 });
  });

  it('puts the labels after the canvases, so their text paints above the ticks', () => {
    visibleChunks = [0, 1];
    const { container } = render(
      <StyledTimeScale widthX={3000} chunkTicks={chunkTicks} renderChunkLabels={renderLabels} />
    );
    const children = [...container.querySelector('[aria-hidden="true"]')!.children];
    const lastCanvas = children.map((el) => el.tagName).lastIndexOf('CANVAS');
    const firstLabel = children.indexOf(screen.getByText('chunk 0'));
    expect(lastCanvas).toBeGreaterThanOrEqual(0);
    expect(firstLabel).toBeGreaterThan(lastCanvas);
  });

  it('cuts the canvas row above it, and nothing at its sides, wherever it is placed', () => {
    visibleChunks = [0];
    render(
      <StyledTimeScale widthX={3000} chunkTicks={chunkTicks} renderChunkLabels={renderLabels} />
    );
    // The canvases sit at the bottom, above the 1 px bottom line, so they start
    // 1 px above the container, as <daw-ruler>'s do.
    const scroll = getComputedStyle(screen.getByText('chunk 0').closest('[aria-hidden="true"]')!);
    expect(scroll.overflowY).toBe('clip');
    expect(scroll.overflowX).toBe('visible');
  });

  it('hides its drawing and its labels from assistive technology', () => {
    visibleChunks = [0];
    const { container } = render(
      <StyledTimeScale widthX={3000} chunkTicks={chunkTicks} renderChunkLabels={renderLabels} />
    );
    const hidden = screen.getByText('chunk 0').closest('[aria-hidden="true"]');
    expect(hidden).not.toBeNull();
    expect(hidden!.querySelectorAll('canvas')).toHaveLength(
      container.querySelectorAll('canvas').length
    );
    expect(container.querySelectorAll('canvas').length).toBe(1);
  });
});

// These tests count pixels at 48 px per second (48000 Hz, 1000 samples per
// pixel), given here: the context's fallback is the editors' default zoom, 1024.
const AXIS_48_PX = evenTime();
const At48PxPerSecond: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <WaveformViewInfoContext value={{ ...viewInfoDefaults, axis: AXIS_48_PX }}>
    {children}
  </WaveformViewInfoContext>
);

describe('SmartScale', () => {
  // 30 s at 48 px per second = 1440 px = two chunks.
  it('does not redraw the ticks when renderTick is a new function', () => {
    visibleChunks = [0, 1];
    const { rerender } = render(
      <At48PxPerSecond>
        <SmartScale durationMs={30000} renderTick={(label) => <i>{'one ' + label}</i>} />
      </At48PxPerSecond>
    );
    expect(clears()).toEqual({ 0: 1, 1: 1 });
    expect(screen.getByText('one 0:00')).toBeDefined();

    rerender(
      <At48PxPerSecond>
        <SmartScale durationMs={30000} renderTick={(label) => <i>{'two ' + label}</i>} />
      </At48PxPerSecond>
    );
    expect(screen.getByText('two 0:00')).toBeDefined();
    expect(clears()).toEqual({ 0: 1, 1: 1 });
  });

  it('does not redraw the ticks when the duration changes and the width does not', () => {
    visibleChunks = [0, 1];
    const { rerender } = render(
      <At48PxPerSecond>
        <SmartScale durationMs={30000} />
      </At48PxPerSecond>
    );
    // 29.99 s at 48 px per second rounds up to the same 1440 px.
    rerender(
      <At48PxPerSecond>
        <SmartScale durationMs={29990} />
      </At48PxPerSecond>
    );
    expect(clears()).toEqual({ 0: 1, 1: 1 });
  });

  it('renders default labels and draws the ticks without renderTick', () => {
    visibleChunks = [0, 1];
    render(
      <At48PxPerSecond>
        <SmartScale durationMs={30000} />
      </At48PxPerSecond>
    );
    expect(screen.getByText('0:00')).toBeDefined();
    expect(log.get(0)!.fillRects.length).toBeGreaterThan(1);
    expect(log.get(1)!.fillRects.length).toBeGreaterThan(1);
  });

  it('draws a major label bold, in timeColor, 2 px right of its tick', () => {
    visibleChunks = [0];
    render(
      <At48PxPerSecond>
        <SmartScale durationMs={30000} />
      </At48PxPerSecond>
    );
    const label = screen.getByText('0:00');
    expect(label.style.left).toBe('2px');
    expect(label.style.fontWeight).toBe('bold');
    expect(label.style.color).toBe('rgb(0, 0, 0)');
    expect(label.style.opacity).toBe('');
  });

  it('draws a minor label in timeColor at 75 % opacity when timeMinorLabelColor is unset', () => {
    visibleChunks = [0];
    render(
      <At48PxPerSecond>
        <SmartScale durationMs={30000} />
      </At48PxPerSecond>
    );
    // 48 px per second: minor ticks every 5 s, labelled.
    const label = screen.getByText('0:05');
    expect(label.style.left).toBe('242px');
    expect(label.style.fontWeight).toBe('normal');
    expect(label.style.color).toBe('rgb(0, 0, 0)');
    expect(label.style.opacity).toBe('0.75');
  });

  it('draws a minor label in timeMinorLabelColor, opaque, when it is set', () => {
    visibleChunks = [0];
    render(
      <ThemeProvider theme={{ ...defaultTheme, timeMinorLabelColor: '#123456' }}>
        <At48PxPerSecond>
          <SmartScale durationMs={30000} />
        </At48PxPerSecond>
      </ThemeProvider>
    );
    const label = screen.getByText('0:05');
    expect(label.style.color).toBe('rgb(18, 52, 86)');
    expect(label.style.opacity).toBe('');
  });

  it('does not fade a minor label in forced colours, whose colour the browser forces', () => {
    forcedColors(true);
    visibleChunks = [0];
    render(
      <At48PxPerSecond>
        <SmartScale durationMs={30000} />
      </At48PxPerSecond>
    );
    const label = screen.getByText('0:05');
    expect(label.style.fontWeight).toBe('normal');
    expect(label.style.opacity).toBe('');
  });

  it("hides an app's renderTick output from assistive technology", () => {
    visibleChunks = [0];
    render(
      <At48PxPerSecond>
        <SmartScale durationMs={30000} renderTick={(label) => <b>{'tick ' + label}</b>} />
      </At48PxPerSecond>
    );
    expect(screen.getByText('tick 0:00').closest('[aria-hidden="true"]')).not.toBeNull();
  });

  describe('in beats mode', () => {
    const scale = (bpm: number, renderTick?: (label: string) => React.ReactNode) => (
      <SongBeats bpm={bpm} timeSignature={[4, 4]}>
        <At48PxPerSecond>
          <SmartScale durationMs={30000} renderTick={renderTick} />
        </At48PxPerSecond>
      </SongBeats>
    );

    it('labels bars and draws bar lines full height', () => {
      visibleChunks = [0, 1];
      render(scale(120));
      // 120 bpm at 48 px per second: a bar is 96 px, so bars are labelled.
      expect(screen.getByText('1')).toBeDefined();
      expect(screen.getByText('2')).toBeDefined();
      expect(log.get(0)!.fillRects).toContainEqual([96, 0, 1, H]);
    });

    it('keeps the ticks across an inline renderTick, and redraws each chunk once on a bpm change', () => {
      visibleChunks = [0, 1];
      const { rerender } = render(scale(120, (label) => <i>{'bar ' + label}</i>));
      expect(clears()).toEqual({ 0: 1, 1: 1 });

      rerender(scale(120, (label) => <i>{'bar ' + label}</i>));
      expect(screen.getByText('bar 2')).toBeDefined();
      expect(clears()).toEqual({ 0: 1, 1: 1 });

      rerender(scale(90, (label) => <i>{'bar ' + label}</i>));
      expect(clears()).toEqual({ 0: 2, 1: 2 });
    });
  });
});
