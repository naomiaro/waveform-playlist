/**
 * A primitive drawn without a root of the browser package above it reads the
 * context's fallback: the view both editors start with (core's defaults), not
 * a zoom of its own (#1181).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import React from 'react';
import {
  DEFAULT_PLAYHEAD_WIDTH,
  DEFAULT_SAMPLE_RATE,
  DEFAULT_SAMPLES_PER_PIXEL,
  DEFAULT_TIMESCALE_HEIGHT,
  DEFAULT_WAVE_HEIGHT,
} from '@waveform-playlist/core';
import { useWaveformViewInfo, type WaveformViewInfo } from '../contexts/WaveformViewInfo';

afterEach(cleanup);

describe('WaveformViewInfoContext without a provider', () => {
  it('is the view both editors start with: 1024 samples per pixel at 48000 Hz', () => {
    let seen: WaveformViewInfo | null = null;
    const Probe: React.FC = () => {
      seen = useWaveformViewInfo();
      return null;
    };
    render(<Probe />);
    expect(seen).toMatchObject({
      axis: { samplesPerPixel: DEFAULT_SAMPLES_PER_PIXEL, sampleRate: DEFAULT_SAMPLE_RATE },
      waveHeight: DEFAULT_WAVE_HEIGHT,
      timeScaleHeight: DEFAULT_TIMESCALE_HEIGHT,
    });
    expect(DEFAULT_SAMPLES_PER_PIXEL).toBe(1024);
  });

  it('draws the playhead 1 px wide, as <daw-playhead> (#1164)', () => {
    let seen: WaveformViewInfo | null = null;
    const Probe: React.FC = () => {
      seen = useWaveformViewInfo();
      return null;
    };
    render(<Probe />);
    expect(seen!.progressBarWidth).toBe(DEFAULT_PLAYHEAD_WIDTH);
    expect(DEFAULT_PLAYHEAD_WIDTH).toBe(1);
  });
});
