/**
 * The default label width of SmartScale follows the root font size without
 * any other change. jsdom lays nothing out, so a ResizeObserver never fires on
 * its own: this one records what is observed and lets a test fire it, as the
 * browser does when the 1rem-wide probe changes width with the root font size.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, renderHook } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { ThemeProvider } from 'styled-components';
import { SmartScale } from '../components/SmartScale';
import { defaultTheme } from '../wfpl-theme';
import { WaveformViewInfoContext, type WaveformViewInfo } from '../contexts/WaveformViewInfo';
import { useRootFontSize } from '../hooks/useRootFontSize';

const observers: Array<{ callback: () => void; targets: Element[] }> = [];
class RecordingResizeObserver {
  private entry: { callback: () => void; targets: Element[] };
  constructor(callback: () => void) {
    this.entry = { callback, targets: [] };
    observers.push(this.entry);
  }
  observe(target: Element) {
    this.entry.targets.push(target);
  }
  disconnect() {
    this.entry.targets = [];
  }
  unobserve() {}
}

function fireResize() {
  for (const { callback, targets } of observers) if (targets.length > 0) callback();
}

function probes(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('div[aria-hidden="true"]')].filter(
    (el) => el.style.width === '1rem'
  );
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', RecordingResizeObserver);
});

afterEach(() => {
  cleanup();
  document.documentElement.style.fontSize = '';
  observers.length = 0;
  vi.unstubAllGlobals();
});

const info: WaveformViewInfo = {
  sampleRate: 48000,
  samplesPerPixel: 128,
  waveHeight: 80,
  timeScaleHeight: 15,
  barWidth: 1,
  barGap: 0,
  roundedBars: false,
  progressBarWidth: 1,
};

describe('useRootFontSize', () => {
  it('is the root font size, and 16 px in a server render', () => {
    document.documentElement.style.fontSize = '20px';
    expect(renderHook(() => useRootFontSize()).result.current).toBe(20);
    function Show() {
      return <>{useRootFontSize()}</>;
    }
    expect(renderToString(<Show />)).toBe('16');
  });

  it('observes one hidden probe for all subscribers, and removes it after the last', () => {
    const a = renderHook(() => useRootFontSize());
    const b = renderHook(() => useRootFontSize());
    expect(probes()).toHaveLength(1);
    expect(probes()[0].style.visibility).toBe('hidden');
    expect(observers.flatMap((o) => o.targets)).toEqual(probes());
    a.unmount();
    expect(probes()).toHaveLength(1);
    b.unmount();
    expect(probes()).toHaveLength(0);
    expect(observers.flatMap((o) => o.targets)).toEqual([]);
  });
});

describe('SmartScale follows a change of the root font size', () => {
  it('spaces its labels again with no other change', () => {
    // A minor (half-second) label is 187.5 px from its neighbours here: at a
    // 120 px root a label character is 56 px wide, too wide for the minors.
    const labels = new Set<string>();
    render(
      <ThemeProvider theme={defaultTheme}>
        <WaveformViewInfoContext value={info}>
          <SmartScale
            durationMs={5000}
            renderTick={(label) => {
              labels.add(label);
              return null;
            }}
          />
        </WaveformViewInfoContext>
      </ThemeProvider>
    );
    expect(labels.has('0:00.5')).toBe(true);

    labels.clear();
    document.documentElement.style.fontSize = '120px';
    act(() => fireResize());
    expect(labels.size).toBeGreaterThan(0);
    expect(labels.has('0:00.5')).toBe(false);
  });
});
