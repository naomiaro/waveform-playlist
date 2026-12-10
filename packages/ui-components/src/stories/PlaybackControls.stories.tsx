import type { Meta, StoryObj } from '@storybook/react';
import React from 'react';
import {
  PlayPauseButton,
  StopButton,
  RewindButton,
  FastForwardButton,
  SkipBackwardButton,
  SkipForwardButton,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  useCreateArrangement,
  LoopButton,
  SetLoopRegionButton,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';

// A simple decorator that provides the WebAudioProvider context
// with an empty track list for UI demonstration
const WaveformProviderDecorator = (Story: React.FC) => <ProviderWithNoTracks Story={Story} />;

// An arrangement with no tracks - controls will be in their default/disabled state
// This allows us to showcase the UI without loading audio files
const ProviderWithNoTracks: React.FC<{ Story: React.FC }> = ({ Story }) => {
  const arrangement = useCreateArrangement();
  const createAdapter = useToneAdapter();
  return (
    <WebAudioProvider
      arrangement={arrangement}
      createAdapter={createAdapter}
      samplesPerPixel={1024}
    >
      <Story />
    </WebAudioProvider>
  );
};

const meta: Meta = {
  title: 'Browser/PlaybackControls',
  decorators: [WaveformProviderDecorator],
  parameters: {
    layout: 'centered',
    docs: {
      description: {
        component: `
Playback control buttons that work with the WebAudioProvider context.

These components automatically connect to the playlist state and handle:
- Play/Pause/Stop operations
- Seeking (Rewind, FastForward, Skip)
- Disabled states based on playback status

**Note:** These stories show the UI without audio - controls will be in their default states.
In a real app, name the audio files in the arrangement (\`audioTrack({ src })\` inside \`useCreateArrangement\`).
        `,
      },
    },
  },
  tags: ['autodocs'],
};

export default meta;

export const AllControls: StoryObj = {
  render: () => (
    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
      <PlayPauseButton />
      <StopButton />
      <RewindButton />
      <FastForwardButton />
      <SkipBackwardButton />
      <SkipForwardButton />
      <SetLoopRegionButton />
      <LoopButton />
    </div>
  ),
};

export const PlayPauseStop: StoryObj = {
  render: () => (
    <div style={{ display: 'flex', gap: '0.5rem' }}>
      <PlayPauseButton />
      <StopButton />
    </div>
  ),
};

export const NavigationControls: StoryObj = {
  render: () => (
    <div style={{ display: 'flex', gap: '0.5rem' }}>
      <RewindButton />
      <SkipBackwardButton skipAmount={5} />
      <SkipForwardButton skipAmount={5} />
      <FastForwardButton />
    </div>
  ),
};

export const CustomSkipAmount: StoryObj = {
  render: () => (
    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
      <SkipBackwardButton skipAmount={10} />
      <span style={{ fontSize: '0.875rem', color: '#666' }}>10 second skip</span>
      <SkipForwardButton skipAmount={10} />
    </div>
  ),
};

export const LoopControls: StoryObj = {
  render: () => (
    <div style={{ display: 'flex', gap: '0.5rem' }}>
      <SetLoopRegionButton />
      <LoopButton />
    </div>
  ),
  parameters: {
    docs: {
      description: {
        story: `
Loop controls follow an Audacity-style workflow:

1. **SetLoopRegionButton** - Creates a loop region from current selection, or clears existing loop region
2. **LoopButton** - Toggles looping behavior on/off

The loop region is displayed only in the timescale area. If LoopButton is clicked without a loop region,
it creates a default loop region (first 10s or 25% of duration).
        `,
      },
    },
  },
};
