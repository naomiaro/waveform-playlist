// #1140: in forced colours the browser forces the colours of elements, not
// what a canvas draws. The inverted mode's bars are holes in a mask that show
// a DOM background, which the browser forces to the page colour: the bars were
// white on white. In forced colours the canvas draws the bars themselves in
// CanvasText, solid, and nothing else, whatever the draw mode, gradient or
// selection says.
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { Channel } from '../components/Channel';
import { SmartChannel } from '../components/SmartChannel';
import { defaultTheme, darkTheme } from '../wfpl-theme';
import { forcedColors, removeMatchMedia } from './helpers/forcedColors';

interface Call {
  op: string;
  args: unknown[];
  fillStyle: unknown;
  globalAlpha: number;
}

let calls: Call[];

beforeEach(() => {
  calls = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function () {
    const state = { fillStyle: '#000000' as unknown, globalAlpha: 1, imageSmoothingEnabled: true };
    const record =
      (op: string) =>
      (...args: unknown[]) => {
        calls.push({ op, args, fillStyle: state.fillStyle, globalAlpha: state.globalAlpha });
      };
    return Object.assign(state, {
      resetTransform: record('resetTransform'),
      scale: record('scale'),
      clearRect: record('clearRect'),
      fillRect: record('fillRect'),
      beginPath: record('beginPath'),
      rect: record('rect'),
      roundRect: record('roundRect'),
      fill: record('fill'),
      createLinearGradient: () => ({ addColorStop() {} }),
    }) as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  removeMatchMedia();
});

// One bar of peaks ±0.5 (8 bits): with barWidth 3 + barGap 1 the bar at x=0
// spans y 20 to 60 of an 80 px channel; the bar at x=4 has no peaks.
const props = {
  index: 0,
  data: new Int8Array([-64, 64, -64, 64, -64, 64, -64, 64]),
  bits: 8 as const,
  length: 8,
  waveHeight: 80,
  barWidth: 3,
  barGap: 1,
  waveOutlineColor: '#ffffff',
  waveFillColor: '#1a7f8e',
};

const ops = (name: string) => calls.filter((c) => c.op === name);

describe('Channel in forced colours', () => {
  it('draws the bar itself in CanvasText in the inverted mode, not the space around it', () => {
    forcedColors(true);
    render(<Channel {...props} drawMode="inverted" />);
    expect(ops('fillRect').map((c) => c.args)).toEqual([[0, 20, 3, 40]]);
    expect(ops('fillRect')[0]).toMatchObject({ fillStyle: 'CanvasText', globalAlpha: 1 });
  });

  it('draws the bar in CanvasText in the normal mode', () => {
    forcedColors(true);
    render(<Channel {...props} drawMode="normal" />);
    expect(ops('fillRect').map((c) => c.args)).toEqual([[0, 20, 3, 40]]);
    expect(ops('fillRect')[0]).toMatchObject({ fillStyle: 'CanvasText', globalAlpha: 1 });
  });

  it('fills rounded bars plainly in the inverted mode: no complement, no even-odd rule', () => {
    forcedColors(true);
    render(<Channel {...props} drawMode="inverted" roundedBars />);
    expect(ops('rect')).toEqual([]);
    expect(ops('roundRect').map((c) => c.args)).toEqual([[0, 20, 3, 40, 1.5]]);
    expect(ops('fill').map((c) => c.args)).toEqual([[]]);
    expect(ops('fill')[0]).toMatchObject({ fillStyle: 'CanvasText', globalAlpha: 1 });
  });

  it('does not use a gradient colour', () => {
    forcedColors(true);
    const gradient = {
      type: 'linear' as const,
      direction: 'vertical' as const,
      stops: [
        { offset: 0, color: '#ff0000' },
        { offset: 1, color: '#0000ff' },
      ],
    };
    render(<Channel {...props} drawMode="normal" waveFillColor={gradient} />);
    expect(ops('fillRect')[0]).toMatchObject({ fillStyle: 'CanvasText' });
  });

  it('keeps the theme colours and the inverted mask without forced colours', () => {
    forcedColors(false);
    render(<Channel {...props} drawMode="inverted" />);
    // The two gaps above and below the bar, in the outline colour.
    expect(ops('fillRect').map((c) => c.args)).toEqual([
      [0, 0, 3, 20],
      [0, 60, 3, 20],
    ]);
    expect(ops('fillRect')[0]).toMatchObject({ fillStyle: '#ffffff' });
  });

  it('redraws when forced colours turn on and off', () => {
    const setForced = forcedColors(false);
    render(<Channel {...props} drawMode="inverted" />);
    expect(ops('clearRect')).toHaveLength(1);

    setForced(true);
    expect(ops('clearRect')).toHaveLength(2);
    expect(ops('fillRect').slice(-1)[0]).toMatchObject({
      args: [0, 20, 3, 40],
      fillStyle: 'CanvasText',
    });

    setForced(false);
    expect(ops('clearRect')).toHaveLength(3);
    expect(ops('fillRect').slice(-1)[0]).toMatchObject({ fillStyle: '#ffffff' });
  });
});

describe('SmartChannel in forced colours', () => {
  const smartProps = { index: 0, data: props.data, bits: 8 as const, length: 8 };

  for (const [name, theme] of [
    ['default', defaultTheme],
    ['dark', darkTheme],
  ] as const) {
    it(`draws a selected track's bars in the same CanvasText, ${name} theme`, () => {
      forcedColors(true);
      render(
        <ThemeProvider theme={theme}>
          <SmartChannel {...smartProps} isSelected />
        </ThemeProvider>
      );
      const fills = ops('fillRect');
      expect(fills.length).toBeGreaterThan(0);
      for (const fill of fills) expect(fill).toMatchObject({ fillStyle: 'CanvasText' });
    });
  }
});
