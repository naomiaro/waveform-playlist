import type { Meta, StoryObj } from '@storybook/react';
import React from 'react';
import type { ClipTrack } from '@waveform-playlist/core';
import { createAnnotationStore } from '@waveform-playlist/core';
import {
  WaveformTracks,
  WaveformSelection,
  WaveformPlayhead,
  WaveformTimescale,
  WaveformAnnotationBoxes,
  AnnotationList,
  PlayPauseButton,
  StopButton,
  AudioPosition,
  WaveformViewOptions,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  ClipInteractionProvider,
  Waveform,
  WaveformRoot,
  WaveformTrackControls,
  DefaultTrackControls,
  TrackName,
  TrackMuteButton,
  TrackSoloButton,
  TrackVolumeSlider,
  TrackReorderGrip,
  TrackRemoveButton,
  useTrack,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import {
  AnnotationProvider,
  ContinuousPlayCheckbox,
  EditableCheckbox,
  LinkEndpointsCheckbox,
} from '@waveform-playlist/annotations';
import type { AnnotationData, RenderAnnotationItemProps } from '@waveform-playlist/core';

const meta: Meta<typeof Waveform> = {
  title: 'Browser/Waveform',
  component: Waveform,
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component: `
The Waveform component provides the main visualization and interaction surface for audio tracks.

**Features:**
- Multi-track waveform display
- Track controls (mute, solo, volume, pan)
- Click-to-seek and selection
- Playhead visualization
- Timescale display

**Note:** These stories show the Waveform component with empty tracks.
To display actual waveforms, name the audio files in an arrangement; a track's row is empty until its audio has loaded (a placeholder is drawn only for a clip with a \`duration\` or peaks).

\`\`\`tsx
import {
  WebAudioProvider,
  Waveform,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';

function MyEditor() {
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/track1.mp3', name: 'Vocals' }),
    audioTrack({ src: '/audio/track2.mp3', name: 'Guitar' }),
  ]);
  const createAdapter = useToneAdapter();

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter} samplesPerPixel={1024}>
      <Waveform />
    </WebAudioProvider>
  );
}
\`\`\`
        `,
      },
    },
  },
  tags: ['autodocs'],
};

export default meta;
type Story = StoryObj<typeof Waveform>;

// Create empty tracks for demonstration
const createEmptyTracks = (count: number): ClipTrack[] => {
  return Array.from({ length: count }, (_, i) => ({
    id: `track-${i + 1}`,
    kind: 'audio',
    name: `Track ${i + 1}`,
    clips: [],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  }));
};

type ProviderProps = Omit<
  React.ComponentProps<typeof WebAudioProvider>,
  'arrangement' | 'createAdapter' | 'children'
>;

/**
 * A provider over an arrangement of tracks with no clips. The arrangement is
 * made once, by the first render, from `makeTracks` (a hook needs a component,
 * so a story cannot make it in its `render` arrow).
 */
const EmptyTracksProvider: React.FC<
  ProviderProps & { makeTracks: () => ClipTrack[]; children: React.ReactNode }
> = ({ makeTracks, children, ...providerProps }) => {
  const arrangement = useCreateArrangement(makeTracks);
  const createAdapter = useToneAdapter();
  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter} {...providerProps}>
      {children}
    </WebAudioProvider>
  );
};

const makeOneTrack = () => createEmptyTracks(1);
const makeTwoTracks = () => createEmptyTracks(2);
const makeThreeTracks = () => createEmptyTracks(3);

export const EmptyEditor: Story = {
  render: () => (
    <EmptyTracksProvider makeTracks={makeOneTrack} samplesPerPixel={1024}>
      <div style={{ padding: '1rem' }}>
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
          <PlayPauseButton />
          <StopButton />
          <AudioPosition />
        </div>
        <Waveform />
      </div>
    </EmptyTracksProvider>
  ),
  parameters: {
    docs: {
      description: {
        story: 'An empty editor with one track, ready for recording or loading audio.',
      },
    },
  },
};

export const MultipleEmptyTracks: Story = {
  render: () => (
    <EmptyTracksProvider makeTracks={makeThreeTracks} samplesPerPixel={1024}>
      <div style={{ padding: '1rem' }}>
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
          <PlayPauseButton />
          <StopButton />
          <AudioPosition />
        </div>
        <Waveform />
      </div>
    </EmptyTracksProvider>
  ),
  parameters: {
    docs: {
      description: {
        story: 'Multiple empty tracks showing the track controls layout.',
      },
    },
  },
};

export const WithoutTimescale: Story = {
  render: () => (
    <EmptyTracksProvider makeTracks={makeTwoTracks} samplesPerPixel={1024}>
      <div style={{ padding: '1rem' }}>
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
          <PlayPauseButton />
          <StopButton />
        </div>
        {/* No <WaveformTimescale />: a part is drawn because it is rendered. */}
        <WaveformRoot>
          <WaveformTrackControls />
          <WaveformTracks />
          <WaveformSelection />
          <WaveformPlayhead />
        </WaveformRoot>
      </div>
    </EmptyTracksProvider>
  ),
  parameters: {
    docs: {
      description: {
        story:
          'The view composed without the timescale ruler: `<WaveformRoot>` with the track controls, the tracks, the selection and the playhead, and no `<WaveformTimescale />`. Useful for compact layouts. `<Waveform />` is the ready-made composition with the ruler.',
      },
    },
  },
};

export const Bare: Story = {
  render: () => (
    <EmptyTracksProvider makeTracks={makeTwoTracks} samplesPerPixel={1024}>
      <div style={{ padding: '1rem' }}>
        {/* Only the tracks, the selection and the playhead: no ruler, no controls column. */}
        <WaveformRoot>
          <WaveformTracks />
          <WaveformSelection />
          <WaveformPlayhead />
        </WaveformRoot>
      </div>
    </EmptyTracksProvider>
  ),
  parameters: {
    docs: {
      description: {
        story:
          'The bare view: `<WaveformRoot>` with the tracks, the selection and the playhead, and neither `<WaveformTimescale />` nor `<WaveformTrackControls />`. A part is drawn because it is rendered.',
      },
    },
  },
};

/** A control of the story's own: `useTrack()` is the track whose panel it is in. */
const TrackSummary: React.FC = () => {
  const { index, muted, volume } = useTrack();
  return (
    <small style={{ display: 'block', opacity: 0.7 }}>
      #{index + 1} · {muted ? 'muted' : `${Math.round(volume * 100)}%`}
    </small>
  );
};

const TracksThatCanBeRemoved: React.FC<{
  children: (remove: (id: string) => void) => React.ReactNode;
}> = ({ children }) => {
  // The arrangement owns the tracks: removing one is a call to it
  const arrangement = useCreateArrangement(makeThreeTracks);
  const createAdapter = useToneAdapter();
  const remove = React.useCallback(
    (trackId: string) => arrangement.removeTrack(trackId),
    [arrangement]
  );
  return (
    <WebAudioProvider
      arrangement={arrangement}
      createAdapter={createAdapter}
      samplesPerPixel={1024}
    >
      {/* Handles a drag by the reorder grip. */}
      <ClipInteractionProvider>
        <div style={{ padding: '1rem' }}>{children(remove)}</div>
      </ClipInteractionProvider>
    </WebAudioProvider>
  );
};

export const TrackControlsWithRemoveAndReorder: Story = {
  render: () => (
    <TracksThatCanBeRemoved>
      {(remove) => (
        <WaveformRoot>
          {/* The children are the panel of ONE track; the part renders them once per track. */}
          <WaveformTrackControls>
            <DefaultTrackControls>
              <TrackSummary />
            </DefaultTrackControls>
            <TrackRemoveButton onRemove={remove} />
            <TrackReorderGrip />
          </WaveformTrackControls>
          <WaveformTracks />
          <WaveformSelection />
          <WaveformPlayhead />
        </WaveformRoot>
      )}
    </TracksThatCanBeRemoved>
  ),
  parameters: {
    docs: {
      description: {
        story:
          "The default panel with one control of the story's own inside it (`useTrack()`), a remove button and a reorder grip beside it. A remove button and a grip are drawn by being rendered. The move buttons need nothing else; dragging by the grip is handled by the `ClipInteractionProvider` around the view.",
      },
    },
  },
};

export const TrackControlsFromPieces: Story = {
  render: () => (
    <EmptyTracksProvider makeTracks={makeThreeTracks} samplesPerPixel={1024}>
      <div style={{ padding: '1rem' }}>
        <WaveformRoot>
          <WaveformTrackControls width={140}>
            <div style={{ height: '100%', padding: 6, boxSizing: 'border-box' }}>
              <TrackName />
              <div style={{ display: 'flex', justifyContent: 'center', gap: 4, margin: '4px 0' }}>
                <TrackMuteButton />
                <TrackSoloButton />
              </div>
              <TrackVolumeSlider />
            </div>
          </WaveformTrackControls>
          <WaveformTracks />
          <WaveformSelection />
          <WaveformPlayhead />
        </WaveformRoot>
      </div>
    </EmptyTracksProvider>
  ),
  parameters: {
    docs: {
      description: {
        story:
          'A panel composed from the pieces, in a 140 px column: name, mute, solo and volume, and no pan slider. Each piece is bound to the track it is drawn for. The slot is as wide as the column and as tall as the row; the panel fills it with `height: 100%`.',
      },
    },
  },
};

const STORY_ANNOTATIONS: AnnotationData[] = [
  { id: 'intro', start: 0, end: 4, lines: ['Intro'] },
  { id: 'verse', start: 4, end: 11, lines: ['First verse'] },
  { id: 'chorus', start: 11, end: 16, lines: ['Chorus'] },
];
// Defined outside the story: a new function or object would render every box and row.
// The story's annotation store (#867): an edit made in the story is kept
// until the page is reloaded.
const STORY_ANNOTATION_STORE = createAnnotationStore(STORY_ANNOTATIONS);
const STORY_ANNOTATION_LIST = { linkEndpoints: true };
const numberedLabel = (_annotation: AnnotationData, index: number) => String(index + 1);
const compactRow = ({ annotation, isActive, onClick, formatTime }: RenderAnnotationItemProps) => (
  <div
    onClick={onClick}
    style={{
      padding: '6px 8px',
      cursor: 'pointer',
      borderLeft: isActive ? '3px solid #ff9800' : '3px solid transparent',
    }}
  >
    <strong>{annotation.lines.join(' ')}</strong> {formatTime(annotation.start)}
  </div>
);

export const AnnotationParts: Story = {
  render: () => (
    <AnnotationProvider>
      <EmptyTracksProvider
        makeTracks={makeOneTrack}
        samplesPerPixel={1024}
        annotationStore={STORY_ANNOTATION_STORE}
        annotationList={STORY_ANNOTATION_LIST}
      >
        <div style={{ padding: '1rem' }}>
          <div style={{ display: 'flex', gap: '1rem', marginBottom: '1rem' }}>
            <ContinuousPlayCheckbox />
            <EditableCheckbox />
            <LinkEndpointsCheckbox />
          </div>
          <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <WaveformRoot>
                <WaveformTimescale />
                <WaveformTracks />
                <WaveformAnnotationBoxes getLabel={numberedLabel} height={40} />
                <WaveformSelection />
                <WaveformPlayhead />
              </WaveformRoot>
            </div>
            <div style={{ width: 260, flexShrink: 0 }}>
              <AnnotationList height={220} scrollActivePosition="nearest">
                {compactRow}
              </AnnotationList>
            </div>
          </div>
        </div>
      </EmptyTracksProvider>
    </AnnotationProvider>
  ),
  parameters: {
    docs: {
      description: {
        story:
          "The annotation parts composed by hand: the row of boxes (`getLabel`, 40 px high) inside the root, and the list in a sidebar with a row of its own. The three checkboxes show and set the provider's annotation options; the boxes and the list read them. The annotations are the story's annotation store, so an edit is kept until the page is reloaded.",
      },
    },
  },
};

export const CustomTrackNames: Story = {
  render: () => (
    <EmptyTracksProvider makeTracks={makeBandTracks} samplesPerPixel={1024}>
      <div style={{ padding: '1rem' }}>
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
          <PlayPauseButton />
          <StopButton />
          <AudioPosition />
        </div>
        <Waveform />
      </div>
    </EmptyTracksProvider>
  ),
  parameters: {
    docs: {
      description: {
        story: 'Tracks with custom names showing a typical multitrack recording setup.',
      },
    },
  },
};

const makeBandTracks = (): ClipTrack[] => [
  {
    id: 'vocals',
    kind: 'audio',
    name: 'Lead Vocals',
    clips: [],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  },
  {
    id: 'guitar',
    kind: 'audio',
    name: 'Electric Guitar',
    clips: [],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  },
  {
    id: 'bass',
    kind: 'audio',
    name: 'Bass',
    clips: [],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  },
  {
    id: 'drums',
    kind: 'audio',
    name: 'Drums',
    clips: [],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  },
];

const makeViewOptionsTracks = (): ClipTrack[] => [
  {
    id: 'vocals',
    kind: 'audio',
    name: 'Vocals',
    clips: [],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  },
  {
    id: 'bass',
    kind: 'audio',
    name: 'Bass',
    clips: [],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  },
];

/**
 * `<WaveformViewOptions>` is the one home of the options that only affect how
 * a view draws. Two views under one provider can differ: the first is a
 * compact strip, the second the usual view with a taller timescale.
 */
export const ViewOptions: Story = {
  render: () => (
    <EmptyTracksProvider makeTracks={makeViewOptionsTracks} samplesPerPixel={1024}>
      <div style={{ padding: '1rem' }}>
        <WaveformViewOptions waveHeight={24}>
          <WaveformRoot>
            <WaveformTracks />
            <WaveformSelection />
            <WaveformPlayhead />
          </WaveformRoot>
        </WaveformViewOptions>
        <div style={{ height: '1rem' }} />
        <WaveformViewOptions waveHeight={100} barWidth={4} barGap={1} progressBarWidth={3}>
          <WaveformRoot>
            <WaveformTimescale height={44} />
            <WaveformTrackControls />
            <WaveformTracks />
            <WaveformSelection />
            <WaveformPlayhead />
          </WaveformRoot>
        </WaveformViewOptions>
      </div>
    </EmptyTracksProvider>
  ),
  parameters: {
    docs: {
      description: {
        story:
          'Row height, bar style and playhead width are props of `<WaveformViewOptions>`, set above a view (or above several). The timescale strip takes its own `height`.',
      },
    },
  },
};
