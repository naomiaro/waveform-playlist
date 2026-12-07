// #819 item 7: TimeScale rendered without a ThemeProvider draws with the
// default theme's colour instead of throwing on the missing theme; its border
// and SmartScale's labels take that colour too.
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, screen } from '@testing-library/react';

vi.mock('../contexts/ScrollViewport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../contexts/ScrollViewport')>()),
  useVisibleChunkIndices: () => [0],
}));

import { StyledTimeScale, TimeScale, type RulerTick } from '../components/TimeScale';
import { SmartScale } from '../components/SmartScale';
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

  it('draws its bottom border in the default theme colour', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // A text colour of its own: a border with no colour would be currentColor.
    const { container } = render(
      <div style={{ color: 'rgb(255, 0, 0)' }}>
        <StyledTimeScale
          widthX={100}
          chunkTicks={chunkTicks}
          renderChunkLabels={renderChunkLabels}
        />
      </div>
    );
    const withBorder = [...container.querySelectorAll('div')].filter(
      (div) => getComputedStyle(div).borderBottomStyle === 'solid'
    );
    expect(withBorder).toHaveLength(1);
    expect(getComputedStyle(withBorder[0]).borderBottomColor).toBe('rgb(0, 0, 0)');
  });

  it("gives SmartScale's labels the default theme colour", () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<SmartScale durationMs={10000} />);
    const labels = screen.getAllByText(/^\d+:\d\d/);
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) expect(label.style.color).toBe('rgb(0, 0, 0)');
  });
});
