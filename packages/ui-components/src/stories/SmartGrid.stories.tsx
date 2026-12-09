import type { Meta, StoryObj } from '@storybook/react';
import React from 'react';
import { ThemeProvider } from 'styled-components';
import { SmartGrid } from '../components/SmartGrid';
import { SmartScale } from '../components/SmartScale';
import { WaveformViewInfoContext } from '../contexts/WaveformViewInfo';
import { DevicePixelRatioProvider } from '../contexts/DevicePixelRatio';
import { BeatsAndBarsProvider } from '../contexts/BeatsAndBars';
import { defaultTheme } from '../wfpl-theme';

const viewInfo = {
  sampleRate: 48000,
  samplesPerPixel: 1000,
  waveHeight: 80,
  timeScaleHeight: 20,
  barWidth: 1,
  barGap: 0,
  roundedBars: false,
  progressBarWidth: 1,
};

const meta: Meta<typeof SmartGrid> = {
  title: 'Components/SmartGrid',
  component: SmartGrid,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  args: { durationMs: 20000, width: 960, height: 160 },
};

export default meta;
type Story = StoryObj<typeof SmartGrid>;

const frame =
  (beats: boolean): NonNullable<Story['decorators']> =>
  (Story: React.ComponentType) => (
    <ThemeProvider theme={defaultTheme}>
      <DevicePixelRatioProvider>
        <WaveformViewInfoContext value={viewInfo}>
          <BeatsAndBarsProvider
            bpm={120}
            timeSignature={[4, 4]}
            scaleMode={beats ? 'beats' : 'temporal'}
          >
            <div style={{ position: 'relative', width: 960, padding: '1rem' }}>
              <SmartScale durationMs={20000} />
              <div style={{ position: 'relative' }}>
                <Story />
              </div>
            </div>
          </BeatsAndBarsProvider>
        </WaveformViewInfoContext>
      </DevicePixelRatioProvider>
    </ThemeProvider>
  );

export const Temporal: Story = { decorators: frame(false) };

export const Beats: Story = { decorators: frame(true) };
