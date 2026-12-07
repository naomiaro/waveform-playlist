import type { Meta, StoryObj } from '@storybook/react';
import React from 'react';
import { MAX_CANVAS_WIDTH } from '@waveform-playlist/core';
import { useTheme } from 'styled-components';
import { TimeScale } from '../components/TimeScale';
import type { RulerTick, TimeScaleProps } from '../components/TimeScale';
import { WaveformViewInfoContext } from '../contexts/WaveformViewInfo';
import { DevicePixelRatioProvider } from '../contexts/DevicePixelRatio';
import type { WaveformTheme } from '../wfpl-theme';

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

interface DemoTick extends RulerTick {
  label?: string;
}

/**
 * Build the two functions TimeScale takes from a fixed list of ticks.
 * In production, SmartScale computes them from core for each visible chunk;
 * these stories test the pure tick renderer in isolation.
 */
function buildTickProps(widthX: number, ticks: DemoTick[]): Omit<TimeScaleProps, 'theme'> {
  const chunkTicks = (chunkIndex: number) =>
    ticks.filter(
      (t) =>
        t.pixel >= chunkIndex * MAX_CANVAS_WIDTH && t.pixel < (chunkIndex + 1) * MAX_CANVAS_WIDTH
    );
  const renderChunkLabels = (chunkIndex: number) =>
    chunkTicks(chunkIndex).map((t) =>
      t.label ? (
        <div
          key={`label-${t.pixel}`}
          style={{
            position: 'absolute',
            left: `${t.pixel + 2}px`,
            top: '1px',
            fontSize: '0.75rem',
            lineHeight: 1,
            whiteSpace: 'nowrap',
            fontWeight: t.type === 'major' ? 'bold' : 'normal',
          }}
        >
          {t.label}
        </div>
      ) : null
    );
  return { widthX, chunkTicks, renderChunkLabels };
}

// Wrapper component that gets theme from context and passes it as prop
const TimeScaleWithTheme = (props: Omit<React.ComponentProps<typeof TimeScale>, 'theme'>) => {
  const theme = useTheme() as WaveformTheme;
  return <TimeScale {...props} theme={theme} />;
};

const meta: Meta<typeof TimeScaleWithTheme> = {
  title: 'Components/TimeScale',
  component: TimeScaleWithTheme,
  parameters: {
    layout: 'padded',
  },
  tags: ['autodocs'],
  decorators: [
    (Story, context) => {
      const theme =
        context.globals.theme === 'dark'
          ? { backgroundColor: '#1e1e1e' }
          : { backgroundColor: '#f5f5f5' };
      return (
        <DevicePixelRatioProvider>
          <WaveformViewInfoContext value={viewInfo}>
            <div style={{ background: theme.backgroundColor, padding: '1rem' }}>
              <Story />
            </div>
          </WaveformViewInfoContext>
        </DevicePixelRatioProvider>
      );
    },
  ],
};

export default meta;
type Story = StoryObj<typeof TimeScaleWithTheme>;

/**
 * TimeScale is a pure tick renderer. It receives the width and two functions
 * of the chunk index: the ticks of that chunk (pixel and tier) and its label
 * elements. It doesn't know about seconds, BPM, or time signatures. Major
 * ticks are full height, minor a quarter, minorMinor an eighth; a line runs
 * across the middle. Use SmartScale stories to see temporal and beats & bars
 * modes in action.
 */
export const Default: Story = {
  args: buildTickProps(800, [
    { pixel: 0, type: 'major', label: '0:00' },
    { pixel: 48, type: 'minorMinor' },
    { pixel: 96, type: 'minorMinor' },
    { pixel: 144, type: 'minorMinor' },
    { pixel: 192, type: 'minorMinor' },
    { pixel: 240, type: 'minor', label: '0:05' },
    { pixel: 288, type: 'minorMinor' },
    { pixel: 336, type: 'minorMinor' },
    { pixel: 384, type: 'minorMinor' },
    { pixel: 432, type: 'minorMinor' },
    { pixel: 480, type: 'major', label: '0:10' },
    { pixel: 528, type: 'minorMinor' },
    { pixel: 576, type: 'minorMinor' },
    { pixel: 624, type: 'minorMinor' },
    { pixel: 672, type: 'minorMinor' },
    { pixel: 720, type: 'minor', label: '0:15' },
    { pixel: 768, type: 'minorMinor' },
  ]),
};

export const CustomLabels: Story = {
  args: buildTickProps(600, [
    { pixel: 0, type: 'major', label: 'Bar 1' },
    { pixel: 100, type: 'minor' },
    { pixel: 200, type: 'major', label: 'Bar 2' },
    { pixel: 300, type: 'minor' },
    { pixel: 400, type: 'major', label: 'Bar 3' },
    { pixel: 500, type: 'minor' },
  ]),
};

export const DenseTickMarks: Story = {
  args: buildTickProps(
    500,
    Array.from(
      { length: 50 },
      (_, i): DemoTick => ({
        pixel: i * 10,
        type: i % 10 === 0 ? 'major' : i % 5 === 0 ? 'minor' : 'minorMinor',
        label: i % 10 === 0 ? `${i / 10}s` : undefined,
      })
    )
  ),
};
