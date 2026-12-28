import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, screen } from '@testing-library/react';
import type { MusicalTime } from '@waveform-playlist/core';
import {
  BeatsAndBarsProvider,
  useBeatsAndBars,
  type BeatsAndBarsContextValue,
} from '../contexts/BeatsAndBars';
import { MusicalTimeContext, resetMusicalTimeWarnings } from '../contexts/MusicalTime';
import { SmartScale } from '../components/SmartScale';
import { WaveformViewInfoContext, useWaveformViewInfo } from '../contexts/WaveformViewInfo';

let seen!: BeatsAndBarsContextValue;
const Probe = () => {
  seen = useBeatsAndBars();
  return null;
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetMusicalTimeWarnings();
});

const nothingSet = { tempos: [], meters: [] };
const song: MusicalTime = {
  tempos: [
    { beat: 0, bpm: 120 },
    { beat: 4, bpm: 60 },
  ],
  meters: [{ beat: 0, numerator: 4, denominator: 4 }],
};

describe('useBeatsAndBars', () => {
  it('is the time ruler and a song in which nothing was set, with no provider at all', () => {
    render(<Probe />);
    expect(seen).toEqual({ scaleMode: 'temporal', musicalTime: nothingSet });
  });

  it('has the tempos of the song whichever ruler is drawn', () => {
    const at = (children: React.ReactNode) =>
      render(<MusicalTimeContext value={song}>{children}</MusicalTimeContext>);
    at(<Probe />);
    expect(seen).toEqual({ scaleMode: 'temporal', musicalTime: song });
    expect(seen.musicalTime).toBe(song);
    at(
      <BeatsAndBarsProvider>
        <Probe />
      </BeatsAndBarsProvider>
    );
    expect(seen.scaleMode).toBe('beats');
    at(
      <BeatsAndBarsProvider scaleMode="temporal">
        <Probe />
      </BeatsAndBarsProvider>
    );
    expect(seen).toEqual({ scaleMode: 'temporal', musicalTime: song });
  });

  it('reads the song below or above its provider', () => {
    render(
      <BeatsAndBarsProvider>
        <MusicalTimeContext value={song}>
          <Probe />
        </MusicalTimeContext>
      </BeatsAndBarsProvider>
    );
    expect(seen).toEqual({ scaleMode: 'beats', musicalTime: song });
  });

  it('keeps its value while nothing changes', () => {
    const ui = () => (
      <MusicalTimeContext value={song}>
        <Probe />
      </MusicalTimeContext>
    );
    const { rerender } = render(ui());
    const before = seen;
    rerender(ui());
    expect(seen).toBe(before);
  });

  it.each<[string, unknown, string]>([
    ['a bpm of 0', { tempos: [{ beat: 0, bpm: 0 }], meters: [] }, 'bpm must be'],
    ['a bpm as text', { tempos: [{ beat: 0, bpm: '90' }], meters: [] }, 'the string "90"'],
    [
      'a meter of 4/6',
      { tempos: [], meters: [{ beat: 0, numerator: 4, denominator: 6 }] },
      'denominator must be',
    ],
    ['null', null, 'tempos: '],
  ])('is 120 bpm in 4/4 for %s, with one warning', (_, value, message) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <React.StrictMode>
        <MusicalTimeContext value={value as MusicalTime}>
          <Probe />
          <Probe />
        </MusicalTimeContext>
      </React.StrictMode>
    );
    expect(seen.musicalTime).toEqual(nothingSet);
    expect(warn.mock.calls.map(([text]) => text)).toEqual([expect.stringContaining(message)]);
  });
});

it('the beats ruler has the bars where the song plays them', () => {
  const View = ({ children }: { children: React.ReactNode }) => (
    <WaveformViewInfoContext
      value={{ ...useWaveformViewInfo(), sampleRate: 48000, samplesPerPixel: 480 }}
    >
      {children}
    </WaveformViewInfoContext>
  );
  render(
    <MusicalTimeContext value={song}>
      <BeatsAndBarsProvider>
        <View>
          <SmartScale
            durationMs={9000}
            renderTick={(label, pixel) => <i data-testid={label}>{pixel}</i>}
          />
        </View>
      </BeatsAndBarsProvider>
    </MusicalTimeContext>
  );
  // 100 px to a second: the first bar lasts 2 s and the second 4 s.
  expect(screen.getByTestId('2').textContent).toBe('200');
  expect(screen.getByTestId('3').textContent).toBe('600');
});
