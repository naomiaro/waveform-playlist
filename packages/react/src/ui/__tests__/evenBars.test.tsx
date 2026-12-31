// What is drawn where bars are evenly spaced (core's `beatsAxis`).
import '../../__tests__/jsdom-polyfills'; // must be first
import React from 'react';
import { render, cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { beatsAxis, fadeCurvePaths } from '@waveform-playlist/core';
import { Clip, type ClipProps } from '../components/Clip';
import { PlayheadWithMarker } from '../components/Playhead';
import { SmartScale } from '../components/SmartScale';
import { MusicalTimeContext, useWaveformViewInfo, WaveformViewInfoContext } from '../contexts';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

/** 60 bpm, and 120 from beat 1 (1 s) on. 100 px a beat. */
const tempos = [
  { beat: 0, bpm: 60 },
  { beat: 1, bpm: 120 },
];
const axis = beatsAxis.create({ tempos, sampleRate: 48000, samplesPerPixel: 240 });

describe('Clip', () => {
  const drawnClip = (props: Partial<ClipProps>) => {
    const { container } = render(
      <ThemeProvider theme={defaultTheme}>
        <Clip
          clipId="c1"
          trackIndex={0}
          clipIndex={0}
          name="Clip"
          startSample={0}
          durationSamples={4 * 48000}
          axis={axis}
          {...props}
        />
      </ThemeProvider>
    );
    return container.querySelector<HTMLElement>('[data-clip-container]')!;
  };

  it('is as wide as its beats, wherever it starts', () => {
    // 0 to 4 s: beat 0 to 7. 0.5 to 2 s: beat 0.5 to 3.
    expect(drawnClip({}).style).toMatchObject({ left: '0px', width: '700px' });
    cleanup();
    const later = drawnClip({ startSample: 24000, durationSamples: 72000 });
    expect(later.style).toMatchObject({ left: '50px', width: '250px' });
  });

  it('draws the time of a fade where the tempo puts it', () => {
    // A fade in of 2 s: a beat for its first half, two for the other.
    const clip = drawnClip({ showFades: true, fadeIn: { duration: 2, type: 'linear' } });
    const curve = clip.querySelector('[data-fade-curve]')!;
    const xAt = (fraction: number) => (fraction <= 0.5 ? fraction * 200 : 400 * fraction - 100);
    const drawnBy = (at?: typeof xAt) =>
      fadeCurvePaths({ width: 300, height: 100, type: 'linear', side: 'fadeIn', gain: 1, xAt: at });
    expect(curve.closest('svg')!.getAttribute('viewBox')).toBe('0 0 300 100');
    expect(curve.getAttribute('d')).toBe(drawnBy(xAt).curve);
    expect(curve.getAttribute('d')).not.toBe(drawnBy().curve);
  });
});

it('PlayheadWithMarker is at the pixel of its time', () => {
  const time = { current: 2 };
  const { container } = render(
    <PlayheadWithMarker position={0} isPlaying={false} visualTimeRef={time} axis={axis} />
  );
  expect((container.firstElementChild as HTMLElement).style.transform).toBe(
    'translate3d(300px, 0, 0)'
  );
});

it('the ruler of minutes and seconds has its lines where the seconds are', () => {
  const At: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <WaveformViewInfoContext value={{ ...useWaveformViewInfo(), axis }}>
      {children}
    </WaveformViewInfoContext>
  );
  render(
    <MusicalTimeContext value={{ tempos, meters: [] }}>
      <At>
        <SmartScale durationMs={4000} renderTick={(label, x) => <i data-x={x}>{label}</i>} />
      </At>
    </MusicalTimeContext>
  );
  expect(screen.getByText('0:01').dataset.x).toBe('100');
  expect(screen.getByText('0:02').dataset.x).toBe('300');
});
