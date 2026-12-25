import { sitePath } from '../../utils/sitePath';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import styled, { useTheme } from 'styled-components';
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
  useAudioSettings,
  useIsPlaying,
  usePlaybackControls,
  usePlaybackRefs,
  useZoom,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  ZoomInButton,
  ZoomOutButton,
  WaveformRoot,
  useCreateArrangement,
  useArrangementTracks,
  useArrangementSources,
  useSpectrogramIntegration,
  useTimeline,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import {
  ClipViewportOriginProvider,
  PlayheadWithMarker,
  SmartScale,
  SpectrogramChannel,
  WaveformFrame,
  WaveformViewInfoContext,
  waveformColorToCss,
  type WaveformTheme,
  type WaveformViewInfo,
} from '@waveform-playlist/ui-components';
import { audioTrack, clipTimelineSamples, ignoreHeldEnter } from '@waveform-playlist/core';
import type { AudioClip, AudioTrackOptions, ClipTrack, SpectrogramConfig } from '@waveform-playlist/core';
import { SpectrogramProvider } from '@waveform-playlist/spectrogram';
import { useDocusaurusTheme } from '../../hooks/useDocusaurusTheme';
import { SourceLoadError } from './SourceLoadError';
import { LoadingBadge, LoadingBadgeFrame } from './LoadingBadge';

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

const ViewLabel = styled.h2`
  font-size: 0.95rem;
  margin: 1rem 0 0.5rem;
`;

const SPECTROGRAM: SpectrogramConfig = {
  fftSize: 2048,
  windowFunction: 'hann',
  frequencyScale: 'mel',
  minFrequency: 0,
  maxFrequency: 20000,
  gainDb: 20,
  rangeDb: 80,
  labels: false,
};

const AUDIO_CONFIGS: AudioTrackOptions[] = [
  { src: sitePath('/media/audio/AlbertKader_Whiptails/07_Bass1.opus'), name: 'Bass' },
  { src: sitePath('/media/audio/AlbertKader_Whiptails/03_Kick.opus'), name: 'Kick' },
].map((config) => ({ ...config, renderMode: 'spectrogram' as const, spectrogramConfig: SPECTROGRAM }));

const VIEW_2_ROW_HEIGHT = 50;
const TIMESCALE_HEIGHT = 20;

/**
 * View 2: built from ui-components' drawing parts, with no browser view part.
 * It registers its scrolling element with the provider, so it follows playback
 * and keeps its zoom anchor like a library view, and its spectrogram rows tell
 * their canvases which view they are in.
 */
function HandBuiltView() {
  const { tracks } = useTimeline();
  const { samplesPerPixel } = useZoom();
  const { sampleRate } = useAudioSettings();
  const { isPlaying } = useIsPlaying();
  const { visualTimeRef } = usePlaybackRefs();
  const { registerScrollContainer, getViewNumber, seekTo } = usePlaybackControls();
  const spectrogram = useSpectrogramIntegration();
  // The provider's theme, which the library's views draw with too.
  const theme = useTheme() as WaveformTheme;
  const scrollElementRef = useRef<HTMLDivElement | null>(null);

  // Stable, so React keeps the element attached across renders. Its cleanup
  // removes the view from the provider.
  const scrollContainerRef = useCallback(
    (element: HTMLDivElement | null) => {
      scrollElementRef.current = element;
      const unregister = registerScrollContainer(element);
      return () => {
        unregister?.();
        scrollElementRef.current = null;
      };
    },
    [registerScrollContainer]
  );
  // Getters over the ref, read by each spectrogram canvas when it registers:
  // canvases register in the commit that mounts the view, before a value
  // kept in state could reach them.
  const viewGetters = useMemo(
    () => ({
      getViewNumber: () => getViewNumber(scrollElementRef.current),
      getScrollContainer: () => scrollElementRef.current,
    }),
    [getViewNumber]
  );

  const durationSeconds = Math.max(0, ...tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)));
  const width = Math.ceil((durationSeconds * sampleRate) / samplesPerPixel);

  const viewInfo = useMemo<WaveformViewInfo>(
    () => ({
      sampleRate,
      samplesPerPixel,
      waveHeight: VIEW_2_ROW_HEIGHT,
      timeScaleHeight: TIMESCALE_HEIGHT,
      barWidth: 1,
      barGap: 0,
      roundedBars: false,
      progressBarWidth: 1,
    }),
    [sampleRate, samplesPerPixel]
  );

  // A click puts the cursor where it lands.
  const handleMouseDown = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const element = scrollElementRef.current;
      if (!element) return;
      const x = event.clientX - element.getBoundingClientRect().left + element.scrollLeft;
      seekTo((x * samplesPerPixel) / sampleRate);
    },
    [samplesPerPixel, sampleRate, seekTo]
  );

  return (
    <WaveformViewInfoContext value={viewInfo}>
      <WaveformFrame
        scrollContainerRef={scrollContainerRef}
        backgroundColor={theme.tracksBackgroundColor || waveformColorToCss(theme.waveOutlineColor)}
        timescaleBackgroundColor={theme.timescaleBackgroundColor}
        tracksWidth={width}
        timescaleWidth={width}
        timescaleGapHeight={TIMESCALE_HEIGHT}
        timescale={<SmartScale durationMs={durationSeconds * 1000} />}
        onTracksMouseDown={handleMouseDown}
        aria-label="View 2"
        timelineLabel="View 2 timeline"
      >
        {tracks.map((track) => (
          <HandBuiltRow
            key={track.id}
            track={track}
            sampleRate={sampleRate}
            samplesPerPixel={samplesPerPixel}
            spectrogram={spectrogram}
            viewGetters={viewGetters}
          />
        ))}
        <PlayheadWithMarker
          position={0}
          isPlaying={isPlaying}
          visualTimeRef={visualTimeRef}
          samplesPerPixel={samplesPerPixel}
          sampleRate={sampleRate}
        />
      </WaveformFrame>
    </WaveformViewInfoContext>
  );
}

const Row = styled.div<{ $height: number }>`
  position: relative;
  height: ${(props) => props.$height}px;
  background: #000;
  border-bottom: 1px solid var(--ifm-color-emphasis-300);
`;

const ClipBox = styled.div.attrs<{ $left: number; $width: number }>((props) => ({
  style: { left: `${props.$left}px`, width: `${props.$width}px` },
}))<{ $left: number; $width: number }>`
  position: absolute;
  top: 0;
  bottom: 0;
`;

function HandBuiltRow({
  track,
  sampleRate,
  samplesPerPixel,
  spectrogram,
  viewGetters,
}: {
  track: ClipTrack;
  sampleRate: number;
  samplesPerPixel: number;
  spectrogram: ReturnType<typeof useSpectrogramIntegration>;
  viewGetters: { getViewNumber: () => number | undefined; getScrollContainer: () => HTMLElement | null };
}) {
  const channels = Math.max(1, ...track.clips.map((clip) => clipChannels(clip)));
  return (
    <Row $height={channels * VIEW_2_ROW_HEIGHT}>
      {track.clips.map((clip) => {
          if (!clip.audioBuffer) return null;
          const { startSample, durationSamples } = clipTimelineSamples(clip, sampleRate);
          const left = Math.floor(startSample / samplesPerPixel);
          const length = Math.floor(durationSamples / samplesPerPixel);
          return (
            <ClipBox key={clip.id} $left={left} $width={length}>
              <ClipViewportOriginProvider originX={left}>
                {Array.from({ length: clipChannels(clip) }, (_, channel) => (
                  <SpectrogramChannel
                    key={channel}
                    index={channel}
                    length={length}
                    waveHeight={VIEW_2_ROW_HEIGHT}
                    clipId={clip.id}
                    onCanvasRegister={spectrogram.registerSpectrogramCanvas}
                    onCanvasUnregister={spectrogram.unregisterSpectrogramCanvas}
                    getViewNumber={viewGetters.getViewNumber}
                    getScrollContainer={viewGetters.getScrollContainer}
                  />
                ))}
              </ClipViewportOriginProvider>
            </ClipBox>
          );
        })}
    </Row>
  );
}

function clipChannels(clip: AudioClip): number {
  return clip.audioBuffer?.numberOfChannels ?? 1;
}

export function MultipleViewsExample() {
  const { theme } = useDocusaurusTheme();
  const arrangement = useCreateArrangement(() => AUDIO_CONFIGS.map((config) => audioTrack(config)));
  const createAdapter = useToneAdapter({ sampleRate: 48000 });
  const tracks = useArrangementTracks(arrangement);
  const { isLoading } = useArrangementSources(arrangement);
  const [showView1, setShowView1] = useState(true);

  return (
    <Container>
      <WebAudioProvider
        arrangement={arrangement}
        createAdapter={createAdapter}
        sampleRate={48000}
        theme={theme}
        automaticScroll
        samplesPerPixel={1024}
        zoomLevels={[256, 512, 1024, 2048, 4096, 8192]}
      >
        <KeyboardShortcuts playback />
        <ControlBar>
          <PlayPauseButton />
          <StopButton />
          <AudioPosition />
          <ZoomInButton />
          <ZoomOutButton />
          <AutomaticScrollCheckbox />
          <button type="button" onClick={() => setShowView1((shown) => !shown)} onKeyDown={ignoreHeldEnter} data-testid="toggle-view-1">
            {showView1 ? 'Remove view 1' : 'Restore view 1'}
          </button>
          <SourceLoadError arrangement={arrangement} />
        </ControlBar>
        <LoadingBadgeFrame>
          {tracks.length > 0 && (
            <SpectrogramProvider colorMap="viridis">
              {showView1 && (
                <section data-view="composed">
                  <ViewLabel>View 1: composed from browser parts</ViewLabel>
                  <WaveformViewOptions waveHeight={100} timelineLabel="View 1 timeline">
                    <WaveformRoot aria-label="View 1">
                      <WaveformTimescale />
                      <WaveformTracks />
                      <WaveformSelection />
                      <WaveformPlayhead />
                    </WaveformRoot>
                  </WaveformViewOptions>
                </section>
              )}
              {/* Narrower than view 1: each view follows the playhead in its own width. */}
              <section data-view="hand-built" style={{ maxWidth: 720 }}>
                <ViewLabel>View 2: built from ui-components parts</ViewLabel>
                <HandBuiltView />
              </section>
            </SpectrogramProvider>
          )}
          <LoadingBadge active={isLoading}>Loading tracks...</LoadingBadge>
        </LoadingBadgeFrame>
      </WebAudioProvider>
    </Container>
  );
}
