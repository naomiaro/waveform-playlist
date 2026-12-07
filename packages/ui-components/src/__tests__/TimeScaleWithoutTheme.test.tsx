// #819 item 7: TimeScale rendered without a ThemeProvider draws with the
// default theme's colour instead of throwing on the missing theme.
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';

vi.mock('../contexts/ScrollViewport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../contexts/ScrollViewport')>()),
  useVisibleChunkIndices: () => [0],
}));

import { StyledTimeScale, TimeScale, type RulerTick } from '../components/TimeScale';
import { defaultTheme } from '../wfpl-theme';

let fillStyles: unknown[];

beforeEach(() => {
  fillStyles = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function () {
    const ctx = {
      fillStyle: '' as unknown,
      resetTransform() {},
      scale() {},
      clearRect() {},
      fillRect() {
        fillStyles.push(ctx.fillStyle);
      },
    };
    return ctx as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const TICKS: RulerTick[] = [{ pixel: 10, type: 'major' }];
const chunkTicks = () => TICKS;
const renderChunkLabels = () => null;

describe('TimeScale without a ThemeProvider', () => {
  it('draws its major ticks in the default theme colour (withTheme)', () => {
    // styled-components warns that no theme was given; that is the case tested.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <StyledTimeScale widthX={100} chunkTicks={chunkTicks} renderChunkLabels={renderChunkLabels} />
    );
    expect(fillStyles).toContain(defaultTheme.timeColor);
  });

  it('draws in the default theme colour when used directly with no theme', () => {
    render(
      <TimeScale widthX={100} chunkTicks={chunkTicks} renderChunkLabels={renderChunkLabels} />
    );
    expect(fillStyles).toContain(defaultTheme.timeColor);
  });
});
