/**
 * The beats ruler draws no ticks where `BeatsAndBarsProvider` has no tempo
 * (`hasTempo` false: a bpm or a time signature that breaks core's rules,
 * #1144), and keeps drawing its ticks for a valid one.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { SmartScale } from '../components/SmartScale';
import { defaultTheme } from '../wfpl-theme';
import { WaveformViewInfoContext, type WaveformViewInfo } from '../contexts/WaveformViewInfo';
import { BeatsAndBarsProvider } from '../contexts/BeatsAndBars';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const info: WaveformViewInfo = {
  sampleRate: 48000,
  samplesPerPixel: 1000,
  waveHeight: 80,
  timeScaleHeight: 15,
  barWidth: 1,
  barGap: 0,
  roundedBars: false,
  progressBarWidth: 1,
};

function beatLabels(bpm: number, timeSignature: [number, number]): string[] {
  const labels: string[] = [];
  render(
    <ThemeProvider theme={defaultTheme}>
      <WaveformViewInfoContext value={info}>
        <BeatsAndBarsProvider bpm={bpm} timeSignature={timeSignature}>
          <SmartScale durationMs={20000} renderTick={(label) => (labels.push(label), null)} />
        </BeatsAndBarsProvider>
      </WaveformViewInfoContext>
    </ThemeProvider>
  );
  return labels;
}

describe('SmartScale without a tempo', () => {
  it('draws beat labels for a valid tempo and meter', () => {
    expect(beatLabels(120, [4, 4])).toContain('2');
  });

  it.each([
    [0, [4, 4]],
    [NaN, [4, 4]],
    [120, [4, 0]],
    [120, [1.5, 4]],
    [120, [4, 6]],
    [120, [33, 4]],
  ] as Array<[number, [number, number]]>)(
    'draws no ticks for bpm %s and %j',
    (bpm, timeSignature) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      expect(beatLabels(bpm, timeSignature)).toEqual([]);
    }
  );
});
