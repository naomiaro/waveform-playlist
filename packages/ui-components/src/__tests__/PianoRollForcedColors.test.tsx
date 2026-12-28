// #1140: in forced colours the piano roll's notes are drawn in CanvasText,
// solid: a canvas keeps its own colours, and a note faded by velocity (alpha
// 0.3 for the softest) would fall under 3:1 against the forced page colour.
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import type { MidiNoteData } from '@waveform-playlist/core';
import { ThemeProvider } from 'styled-components';
import { PianoRollChannel } from '../components/PianoRollChannel';
import { SmartChannel } from '../components/SmartChannel';
import { defaultTheme } from '../wfpl-theme';
import { forcedColors, removeMatchMedia } from './helpers/forcedColors';

interface Fill {
  fillStyle: unknown;
  globalAlpha: number;
}

let fills: Fill[];
let clears: number;

beforeEach(() => {
  fills = [];
  clears = 0;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function () {
    const state = { fillStyle: '#000000' as unknown, globalAlpha: 1, imageSmoothingEnabled: true };
    return Object.assign(state, {
      resetTransform() {},
      scale() {},
      beginPath() {},
      roundRect() {},
      clearRect() {
        clears++;
      },
      fill() {
        fills.push({ fillStyle: state.fillStyle, globalAlpha: state.globalAlpha });
      },
    }) as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  removeMatchMedia();
});

const NOTES: MidiNoteData[] = [
  { midi: 60, name: 'C4', startBeat: 0.1, durationBeats: 0.2, velocity: 0.1 },
  { midi: 64, name: 'E4', startBeat: 0.4, durationBeats: 0.2, velocity: 0.9 },
];

const props = {
  index: 0,
  midiNotes: NOTES,
  length: 100,
  waveHeight: 80,
  devicePixelRatio: 1,
  pixelAtBeat: (beat: number) => beat * 100,
  noteColor: '#2a7070',
};

describe('PianoRollChannel in forced colours', () => {
  it('draws every note in CanvasText, solid, selected or not', () => {
    forcedColors(true);
    const { unmount } = render(<PianoRollChannel {...props} />);
    render(<PianoRollChannel {...props} isSelected />);
    unmount();
    expect(fills).toHaveLength(4);
    for (const fill of fills) expect(fill).toEqual({ fillStyle: 'CanvasText', globalAlpha: 1 });
  });

  it('keeps the note colour and the velocity without forced colours', () => {
    forcedColors(false);
    render(<PianoRollChannel {...props} />);
    expect(fills.map((f) => f.fillStyle)).toEqual(['#2a7070', '#2a7070']);
    expect(fills[0].globalAlpha).toBeCloseTo(0.37);
    expect(fills[1].globalAlpha).toBeCloseTo(0.93);
  });

  it('redraws when forced colours turn on and off', () => {
    const setForced = forcedColors(false);
    render(<PianoRollChannel {...props} />);
    expect(clears).toBe(1);
    setForced(true);
    expect(clears).toBe(2);
    expect(fills.slice(-1)[0]).toEqual({ fillStyle: 'CanvasText', globalAlpha: 1 });
    setForced(false);
    expect(clears).toBe(3);
    expect(fills.slice(-1)[0].fillStyle).toBe('#2a7070');
  });

  it('redraws a note colour of CanvasText too: forced colours also drop the velocity', () => {
    const setForced = forcedColors(false);
    render(<PianoRollChannel {...props} noteColor="CanvasText" />);
    expect(fills[0].globalAlpha).toBeCloseTo(0.37);
    setForced(true);
    expect(clears).toBe(2);
    expect(fills.slice(-2)).toEqual([
      { fillStyle: 'CanvasText', globalAlpha: 1 },
      { fillStyle: 'CanvasText', globalAlpha: 1 },
    ]);
  });
});

describe('PianoRollChannel without colour props', () => {
  it("draws the notes and the background in defaultTheme's piano-roll colours", () => {
    forcedColors(false);
    const { noteColor: _n, ...bare } = props;
    const { container } = render(<PianoRollChannel {...bare} />);
    const selected = render(<PianoRollChannel {...bare} isSelected />);
    expect(fills.map((f) => f.fillStyle)).toEqual([
      defaultTheme.pianoRollNoteColor,
      defaultTheme.pianoRollNoteColor,
      defaultTheme.pianoRollNoteColor,
      defaultTheme.pianoRollNoteColor,
    ]);
    const box = container.firstElementChild as HTMLElement;
    const toRgb = (hex: string) =>
      `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(', ')})`;
    expect(getComputedStyle(box).backgroundColor).toBe(
      toRgb(defaultTheme.pianoRollBackgroundColor)
    );
    expect(
      getComputedStyle(selected.container.firstElementChild as HTMLElement).backgroundColor
    ).toBe(toRgb(defaultTheme.pianoRollSelectedBackgroundColor!));
  });
});

// #1191: a selected MIDI clip changes its background; its notes keep their colour.
describe('a selected PianoRollChannel', () => {
  const colours = { backgroundColor: 'rgb(1, 2, 3)', selectedBackgroundColor: 'rgb(4, 5, 6)' };
  const background = (container: HTMLElement) =>
    getComputedStyle(container.firstElementChild as HTMLElement).backgroundColor;

  it('takes selectedBackgroundColor and does not draw its notes again', () => {
    forcedColors(false);
    const { container, rerender } = render(<PianoRollChannel {...props} {...colours} />);
    expect(background(container)).toBe('rgb(1, 2, 3)');
    rerender(<PianoRollChannel {...props} {...colours} isSelected />);
    expect(background(container)).toBe('rgb(4, 5, 6)');
    expect(clears).toBe(1);
    expect(fills.map((f) => f.fillStyle)).toEqual(['#2a7070', '#2a7070']);
  });

  it("is drawn by SmartChannel in the theme's colours", () => {
    forcedColors(false);
    const theme = {
      ...defaultTheme,
      pianoRollNoteColor: '#010203',
      pianoRollBackgroundColor: 'rgb(1, 2, 3)',
      pianoRollSelectedBackgroundColor: 'rgb(4, 5, 6)',
    };
    const channel = (isSelected: boolean) => (
      <ThemeProvider theme={theme}>
        <SmartChannel
          index={0}
          data={new Int16Array()}
          bits={16}
          length={100}
          midiNotes={NOTES}
          pixelAtBeat={props.pixelAtBeat}
          isSelected={isSelected}
        />
      </ThemeProvider>
    );
    const { container, rerender } = render(channel(false));
    expect(background(container)).toBe('rgb(1, 2, 3)');
    rerender(channel(true));
    expect(background(container)).toBe('rgb(4, 5, 6)');
    expect(new Set(fills.map((f) => f.fillStyle))).toEqual(new Set(['#010203']));
  });

  it('stays see-through with transparentBackground', () => {
    forcedColors(false);
    const { container } = render(
      <PianoRollChannel {...props} {...colours} isSelected transparentBackground />
    );
    expect(background(container)).toBe('rgba(0, 0, 0, 0)');
  });
});
