import { sitePath } from '../../utils/sitePath';
import React from 'react';
import styled from 'styled-components';
import {
  PlayPauseButton,
  StopButton,
  AudioPosition,
  AutomaticScrollCheckbox,
  KeyboardShortcuts,
  WaveformTimescale,
  WaveformTracks,
  WaveformSelection,
  WaveformPlayhead,
  WaveformViewOptions,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  ClipInteractionProvider,
  ZoomInButton,
  ZoomOutButton,
  MasterVolumeControl,
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
  DefaultTrackControls,
  TrackReorderGrip,
  useCreateArrangement,
  useArrangementSources,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { PlayheadWithMarker } from '@waveform-playlist/ui-components';
import { audioTrack } from '@waveform-playlist/core';
import type { AudioTrackOptions } from '@waveform-playlist/core';
import { useDocusaurusTheme } from '../../hooks/useDocusaurusTheme';
import { SourceLoadError } from './SourceLoadError';
import { LoadingBadge, LoadingBadgeFrame } from './LoadingBadge';

// Stem tracks configuration - Albert Kader "Whiptails" minimal techno (all stems)
const audioConfigs: AudioTrackOptions[] = [
  {
    src: sitePath('/media/audio/AlbertKader_Whiptails/01_Loop1.opus'),
    name: 'Loop 1',
  },
  {
    src: sitePath('/media/audio/AlbertKader_Whiptails/02_Loop2.opus'),
    name: 'Loop 2',
  },
  {
    src: sitePath('/media/audio/AlbertKader_Whiptails/03_Kick.opus'),
    name: 'Kick',
  },
  {
    src: sitePath('/media/audio/AlbertKader_Whiptails/04_Snare.opus'),
    name: 'Snare',
  },
  {
    src: sitePath('/media/audio/AlbertKader_Whiptails/05_Claps.opus'),
    name: 'Claps',
  },
  {
    src: sitePath('/media/audio/AlbertKader_Whiptails/06_HiHat.opus'),
    name: 'HiHat',
  },
  {
    src: sitePath('/media/audio/AlbertKader_Whiptails/07_Bass1.opus'),
    name: 'Bass 1',
  },
  {
    src: sitePath('/media/audio/AlbertKader_Whiptails/08_Bass2.opus'),
    name: 'Bass 2',
  },
  {
    src: sitePath('/media/audio/AlbertKader_Whiptails/09_Synth1.opus'),
    name: 'Synth 1',
  },
  {
    src: sitePath('/media/audio/AlbertKader_Whiptails/10_Synth2.opus'),
    name: 'Synth 2',
  },
  {
    src: sitePath('/media/audio/AlbertKader_Whiptails/11_Vox_Dry.opus'),
    name: 'Vox Dry',
  },
  {
    src: sitePath('/media/audio/AlbertKader_Whiptails/12_Vox_Wet.opus'),
    name: 'Vox Wet',
  },
];

const Container = styled.div`
  max-width: 1400px;
  margin: 0 auto;
`;

const Controls = styled.div`
  display: flex;
  gap: 0.5rem;
  align-items: center;
  padding: 1rem;
  background: var(--ifm-background-surface-color, #f8f9fa);
  border: 1px solid var(--ifm-color-emphasis-300, #dee2e6);
  border-radius: 0.5rem;
  margin-bottom: 1.5rem;
  flex-wrap: wrap;
`;

const ControlGroup = styled.div`
  display: flex;
  gap: 0.5rem;
  align-items: center;
  padding-right: 1rem;
  border-right: 1px solid var(--ifm-color-emphasis-300, #dee2e6);

  &:last-child {
    border-right: none;
  }
`;

export function StemTracksExample() {
  const { theme } = useDocusaurusTheme();

  // The arrangement owns the tracks (reordering included) and loads their audio
  // - each row is empty until its audio has loaded (a placeholder is drawn only
  // for a clip with a `duration` or peaks)
  const arrangement = useCreateArrangement(() => audioConfigs.map((config) => audioTrack(config)));
  const createAdapter = useToneAdapter({ sampleRate: 48000 });
  const sources = useArrangementSources(arrangement);
  const totalCount = sources.sources.size;
  const loadedCount = totalCount - sources.pendingCount - sources.failedCount;

  return (
    <Container>
      <WebAudioProvider
        arrangement={arrangement}
        createAdapter={createAdapter}
        sampleRate={48000}
        samplesPerPixel={512}
        mono
        automaticScroll={true}
        theme={theme}
      >
        <ClipInteractionProvider>
          <KeyboardShortcuts playback undo />
          <Controls>
            <ControlGroup>
              <PlayPauseButton />
              <StopButton />
              <SourceLoadError arrangement={arrangement} />
            </ControlGroup>

            <ControlGroup>
              <ZoomInButton />
              <ZoomOutButton />
            </ControlGroup>

            <ControlGroup>
              <AudioPosition />
            </ControlGroup>

            <ControlGroup>
              <MasterVolumeControl />
            </ControlGroup>

            <ControlGroup>
              <AutomaticScrollCheckbox />
            </ControlGroup>

          </Controls>

          <LoadingBadgeFrame>
            <WaveformViewOptions waveHeight={100} barWidth={4} barGap={0}>
              <WaveformRoot>
                <WaveformTimescale />
                <WaveformLoopRegion />
                <WaveformTrackControls>
                  <DefaultTrackControls />
                  <TrackReorderGrip />
                </WaveformTrackControls>
                <WaveformTracks />
                <WaveformSelection />
                <WaveformPlayhead renderPlayhead={PlayheadWithMarker} />
              </WaveformRoot>
            </WaveformViewOptions>
            <LoadingBadge active={sources.isLoading}>Loading: {loadedCount}/{totalCount}</LoadingBadge>
          </LoadingBadgeFrame>
        </ClipInteractionProvider>
      </WebAudioProvider>
    </Container>
  );
}
