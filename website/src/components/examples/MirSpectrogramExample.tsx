import { sitePath } from '../../utils/sitePath';
import React, { useCallback } from 'react';
import styled from 'styled-components';
import {
  PlayPauseButton,
  StopButton,
  RewindButton,
  AudioPosition,
  AutomaticScrollCheckbox,
  ClearAllButton,
  KeyboardShortcuts,
  WaveformTimescale,
  WaveformTracks,
  WaveformSelection,
  WaveformPlayhead,
  WaveformClipHeaders,
  WaveformViewOptions,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  ZoomInButton,
  ZoomOutButton,
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
  DefaultTrackControls,
  TrackRemoveButton,
  useCreateArrangement,
  useArrangementTracks,
  useArrangementSources,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';
import type { AudioTrackOptions, SpectrogramConfig, RenderMode } from '@waveform-playlist/core';
import { SpectrogramProvider } from '@waveform-playlist/spectrogram';
import { useDocusaurusTheme } from '../../hooks/useDocusaurusTheme';
import { FileDropZone } from '../FileDropZone';
import { SourceLoadError } from './SourceLoadError';
import { LoadingBadge, LoadingBadgeFrame } from './LoadingBadge';
import { FailedDropsAlert, useFailedDrops } from './FailedDrops';
import { addUserTracks } from './addUserTracks';

const Container = styled.div`
  max-width: 1400px;
  margin: 0 auto;
`;

const ControlBar = styled.div`
  display: flex;
  gap: 0.5rem;
  align-items: center;
  padding: 0.75rem 1rem;
  flex-wrap: wrap;
  background: var(--ifm-background-surface-color, #f5f5f5);
  border-radius: 6px;
  margin-bottom: 1rem;
`;



const StyledDropZone = styled(FileDropZone)`
  margin-top: 1rem;
`;

const TRACK_CONFIGS: { src: string; name: string; defaultMode: RenderMode }[] = [
  {
    src: sitePath('/media/audio/AlbertKader_Whiptails/09_Synth1.opus'),
    name: 'Synth',
    defaultMode: 'waveform',
  },
  {
    src: sitePath('/media/audio/AlbertKader_Whiptails/07_Bass1.opus'),
    name: 'Bass',
    defaultMode: 'waveform',
  },
  {
    src: sitePath('/media/audio/AlbertKader_Whiptails/03_Kick.opus'),
    name: 'Kick',
    defaultMode: 'waveform',
  },
  {
    src: sitePath('/media/audio/AlbertKader_Whiptails/06_HiHat.opus'),
    name: 'HiHat',
    defaultMode: 'waveform',
  },
];

const DEFAULT_SPECTROGRAM_CONFIG: SpectrogramConfig = {
  fftSize: 2048,
  windowFunction: 'hann',
  frequencyScale: 'mel',
  minFrequency: 0,
  maxFrequency: 20000,
  gainDb: 20,
  rangeDb: 80,
  labels: false,
};

const AUDIO_CONFIGS: AudioTrackOptions[] = TRACK_CONFIGS.map((tc) => ({
  src: tc.src,
  name: tc.name,
  renderMode: tc.defaultMode,
  spectrogramConfig: DEFAULT_SPECTROGRAM_CONFIG,
}));

export function MirSpectrogramExample() {
  const { theme } = useDocusaurusTheme();
  // The arrangement owns the tracks and loads their audio; dropped files are
  // added to it
  const arrangement = useCreateArrangement(() => AUDIO_CONFIGS.map((config) => audioTrack(config)));
  const createAdapter = useToneAdapter({ sampleRate: 48000 });
  const tracks = useArrangementTracks(arrangement);
  const { isLoading } = useArrangementSources(arrangement);
  // Dropped files that could not be decoded: their tracks are removed, the list stays
  const failedDrops = useFailedDrops(arrangement);

  const handleRemoveTrack = useCallback(
    (trackId: string) => arrangement.removeTrack(trackId),
    [arrangement]
  );

  // ClearAllButton stops playback first
  const handleClearAll = useCallback(() => arrangement.setTracks([]), [arrangement]);

  // One track per file, named after the file without its extension
  const handleFiles = useCallback(
    (files: File[]) => {
      addUserTracks(
        arrangement,
        files
          .filter((f) => f.type.startsWith('audio/'))
          .map((file) => audioTrack({ src: file, spectrogramConfig: DEFAULT_SPECTROGRAM_CONFIG }))
      );
    },
    [arrangement]
  );

  return (
    <Container>
      <p style={{ fontSize: '0.85rem', color: 'var(--ifm-font-color-secondary)', margin: '0 0 0.75rem' }}>
        Use the <strong>...</strong> menu in each track's controls to change render mode or spectrogram settings per-track.
      </p>

      {/* The provider stays mounted when every track is cleared; only the
          controls and the editor follow the track count. So the badge's
          status region exists before a dropped file's loading text appears. */}
      <WebAudioProvider
        arrangement={arrangement}
        createAdapter={createAdapter}
        sampleRate={48000}
        theme={theme}
        automaticScroll
        samplesPerPixel={8192}
        zoomLevels={[512, 1024, 2048, 4096, 8192, 16384, 32768]}
      >
        {tracks.length > 0 && (
          <>
            <KeyboardShortcuts playback />
            <ControlBar>
              <RewindButton />
              <PlayPauseButton />
              <StopButton />
              <AudioPosition />
              <ZoomInButton />
              <ZoomOutButton />
              <AutomaticScrollCheckbox />
              <ClearAllButton onClearAll={handleClearAll} />
              <SourceLoadError arrangement={arrangement} />
            </ControlBar>
          </>
        )}
        <LoadingBadgeFrame>
          {tracks.length > 0 && (
            <SpectrogramProvider colorMap="viridis">
              <WaveformViewOptions waveHeight={100} barWidth={1} barGap={0}>
                <WaveformRoot>
                  <WaveformTimescale />
                  <WaveformLoopRegion />
                  <WaveformTrackControls width={180}>
                    <DefaultTrackControls />
                    <TrackRemoveButton onRemove={handleRemoveTrack} />
                  </WaveformTrackControls>
                  <WaveformTracks>
                    <WaveformClipHeaders />
                  </WaveformTracks>
                  <WaveformSelection />
                  <WaveformPlayhead />
                </WaveformRoot>
              </WaveformViewOptions>
            </SpectrogramProvider>
          )}
          <LoadingBadge active={isLoading}>Loading tracks...</LoadingBadge>
        </LoadingBadgeFrame>
      </WebAudioProvider>

      <StyledDropZone
        accept="audio/*"
        onFiles={handleFiles}
        fileFilter={(f) => f.type.startsWith('audio/')}
        label="Drop audio files here to add tracks, or click to browse"
        dragLabel="Drop audio files here"
      />
      <FailedDropsAlert drops={failedDrops} />
    </Container>
  );
}
