import styled from 'styled-components';
import {
  PlayPauseButton,
  StopButton,
  AudioPosition,
  WaveformViewOptions,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  Waveform,
  ZoomInButton,
  ZoomOutButton,
  MasterVolumeControl,
  useCreateArrangement,
  useArrangementSources,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';
import type { WaveformTheme } from '@waveform-playlist/ui-components';

// Audio stems served from website/static (Vite publicDir).
const audioConfigs = [
  { src: '/media/audio/AlbertKader_Whiptails/03_Kick.opus', name: 'Kick' },
  { src: '/media/audio/AlbertKader_Whiptails/04_Snare.opus', name: 'Snare' },
  { src: '/media/audio/AlbertKader_Whiptails/07_Bass1.opus', name: 'Bass' },
];

// Amber/gold gradient bars on a dark surface — matches the page chrome.
// waveOutlineColor is the canvas background; waveFillColor draws the bars.
const theme: Partial<WaveformTheme> = {
  waveOutlineColor: '#1d1d26',
  waveFillColor: {
    type: 'linear',
    direction: 'vertical',
    stops: [
      { offset: 0, color: '#d4a574' },
      { offset: 0.5, color: '#c49a6c' },
      { offset: 1, color: '#d4a574' },
    ],
  },
  waveProgressColor: 'rgba(232, 192, 144, 0.35)',
  selectedWaveOutlineColor: '#241f2b',
  selectedWaveFillColor: {
    type: 'linear',
    direction: 'vertical',
    stops: [
      { offset: 0, color: '#e8c090' },
      { offset: 0.5, color: '#d4a87c' },
      { offset: 1, color: '#e8c090' },
    ],
  },
  tracksBackgroundColor: '#16161e',
  timescaleBackgroundColor: '#1d1d26',
  timeColor: '#9a9aa6',
  playheadColor: '#d08070',
  selectionColor: 'rgba(212, 165, 116, 0.18)',
  // Track-controls surface (mute/solo/volume/pan panel)
  backgroundColor: '#16161e',
  surfaceColor: '#1d1d26',
  selectedTrackControlsBackground: '#2a2433',
  selectedTrackIndicatorColor: '#d4a574',
  borderColor: '#2a2a35',
  textColor: '#e6e6ea',
  textColorMuted: '#9a9aa6',
  buttonBackground: '#26262f',
  buttonText: '#e6e6ea',
  buttonBorder: '#3a3a46',
  buttonHoverBackground: '#31313d',
  sliderTrackColor: '#3a3a46',
  sliderThumbColor: '#d4a574',
};

const Page = styled.main`
  max-width: 1100px;
  margin: 0 auto;
  padding: 2.5rem 1.5rem 4rem;
  color: #e6e6ea;
  font-family:
    system-ui,
    -apple-system,
    sans-serif;
`;

const Header = styled.header`
  margin-bottom: 1.5rem;

  h1 {
    margin: 0 0 0.4rem;
    color: #d08070;
    font-size: 1.5rem;
    letter-spacing: 0.02em;
  }
  p {
    margin: 0;
    color: #9a9aa6;
    font-size: 0.95rem;
  }
  code {
    font-family: 'Courier New', monospace;
    color: #c49a6c;
  }
`;

const Controls = styled.div`
  display: flex;
  gap: 1rem;
  align-items: center;
  flex-wrap: wrap;
  padding: 0.9rem 1.1rem;
  margin-bottom: 1.25rem;
  border: 1px solid #2a2a35;
  border-radius: 0.5rem;
  background: #1d1d26;
`;

export function App() {
  const createAdapter = useToneAdapter({ sampleRate: 48000 });
  // The arrangement owns the tracks and loads their audio: each row is empty
  // until its audio has loaded (a placeholder is drawn only for a clip with a
  // `duration` or peaks). The AudioContext stays suspended until the first user
  // gesture — see "AudioContext and user gestures" in README.md.
  const arrangement = useCreateArrangement(() => audioConfigs.map((config) => audioTrack(config)));
  const sources = useArrangementSources(arrangement);
  const failed = [...sources.sources.values()].find((source) => source.status === 'failed');
  const loadedCount = sources.sources.size - sources.pendingCount - sources.failedCount;

  return (
    <Page>
      <Header>
        <h1>Waveform Playlist — React multitrack starter</h1>
        <p>
          <code>WebAudioProvider</code> with the default Tone.js engine: three stems,
          mute/solo/volume/pan per track, zoom, and master volume. Audio starts on the first
          Play click — never before a user gesture.
        </p>
      </Header>

      <WebAudioProvider
        arrangement={arrangement}
        createAdapter={createAdapter}
        sampleRate={48000}
        samplesPerPixel={1024}
        mono
        automaticScroll
        theme={theme}
      >
        <Controls>
          <PlayPauseButton />
          <StopButton />
          <ZoomInButton />
          <ZoomOutButton />
          <AudioPosition />
          <MasterVolumeControl />
          {sources.isLoading && (
            <span style={{ fontSize: '0.875rem', color: '#9a9aa6' }}>
              Loading {loadedCount}/{sources.sources.size}…
            </span>
          )}
          {failed && (
            <span style={{ fontSize: '0.875rem', color: '#d08070' }}>
              Error loading audio: {failed.error?.message ?? 'the file could not be loaded'}
            </span>
          )}
        </Controls>

        <WaveformViewOptions waveHeight={90} barWidth={3} barGap={1} roundedBars>
          <Waveform />
        </WaveformViewOptions>
      </WebAudioProvider>
    </Page>
  );
}
