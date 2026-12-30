import { sitePath } from '../../utils/sitePath';
import React, { useState, useEffect } from 'react';
import styled from 'styled-components';
import type * as ToneNs from 'tone';
import {
  usePlaybackControls,
  loadWaveformData,
  PlayPauseButton,
  StopButton,
  AudioPosition,
  WaveformTimescale,
  WaveformTracks,
  WaveformSelection,
  WaveformPlayhead,
  WaveformViewOptions,
} from '@waveform-playlist/browser';
import {
  MediaElementProvider,
  useMediaElementTrack,
  PlaybackRateSelect,
  MediaElementWaveformRoot,
} from '@waveform-playlist/browser/media-element';
import { getGlobalAudioContext } from '@waveform-playlist/playout';
import { PlayheadWithMarker } from '@waveform-playlist/ui-components';
import { useDocusaurusTheme } from '../../hooks/useDocusaurusTheme';

// Audio files with pre-computed peaks
const AUDIO_CONFIGS = [
  {
    source: sitePath('/media/audio/AlbertKader_Ubiquitous/08_Bass.opus'),
    peaksSrc: sitePath('/media/audio/AlbertKader_Ubiquitous/08_Bass.dat'),
    name: 'Bass',
  },
  {
    source: sitePath('/media/audio/AlbertKader_Ubiquitous/01_Kick.opus'),
    peaksSrc: sitePath('/media/audio/AlbertKader_Ubiquitous/01_Kick.dat'),
    name: 'Kick',
  },
];

const Container = styled.div`
  max-width: 1200px;
  margin: 0 auto;
`;

const Section = styled.div`
  margin-bottom: 2rem;
`;

const SectionLabel = styled.h2.attrs({ className: 'heading-as-h3' })`
  margin-bottom: 0.5rem;
  font-size: 1rem;
  color: var(--ifm-font-color-secondary, #666);
`;

const Controls = styled.div`
  display: flex;
  gap: 1rem;
  align-items: center;
  padding: 1rem;
  background: var(--ifm-background-surface-color, #f8f9fa);
  border: 1px solid var(--ifm-color-emphasis-300, #dee2e6);
  border-radius: 0.5rem;
  margin-bottom: 1rem;
  flex-wrap: wrap;
`;

const ControlGroup = styled.div`
  display: flex;
  gap: 0.5rem;
  align-items: center;
`;

const Button = styled.button<{ $active?: boolean }>`
  padding: 0.5rem 1rem;
  border: 1px solid var(--ifm-color-emphasis-300, #ccc);
  border-radius: 0.25rem;
  background: ${props => props.$active
    ? 'var(--ifm-color-primary, #3578e5)'
    : 'var(--ifm-background-color, white)'};
  color: ${props => props.$active
    ? 'var(--wfpl-on-primary, #0a0a0f)'
    : 'var(--ifm-font-color-base, #333)'};
  cursor: pointer;
  font-size: 1rem;

  &:hover {
    background: ${props => props.$active
      ? 'var(--ifm-color-primary-dark, #2a5db0)'
      : 'var(--ifm-color-emphasis-200, #eee)'};
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

const SpeedButton = styled(Button)`
  min-width: 50px;
`;

const Label = styled.span`
  font-size: 0.875rem;
  color: var(--ifm-font-color-secondary, #666);
  margin-right: 0.5rem;
`;

const TimeDisplay = styled(AudioPosition)`
  font-family: 'Courier New', monospace;
  font-size: 1rem;
  padding: 0.25rem 0.5rem;
  background: var(--ifm-color-emphasis-100, #f0f0f0);
  border-radius: 0.25rem;
  min-width: 80px;
  text-align: center;
`;

// Transport from the library's controls: they read the nearest provider, so
// each of the three players on this page gets its own set.
function PlaybackControls() {
  return (
    <Controls>
      <ControlGroup>
        <PlayPauseButton />
        <StopButton />
      </ControlGroup>

      <ControlGroup>
        <TimeDisplay />
      </ControlGroup>

      <ControlGroup>
        <Label>Speed:</Label>
        <PlaybackRateSelect />
      </ControlGroup>
    </Controls>
  );
}

/**
 * Deep link: `/examples/media-element?t=8` starts the first player at 8
 * seconds. The effect runs before the player has loaded; the provider stores
 * the position and moves the player to it when it arrives.
 */
function StartAtQueryTime() {
  const { seekTo } = usePlaybackControls();

  useEffect(() => {
    const start = Number(new URLSearchParams(window.location.search).get('t'));
    if (Number.isFinite(start) && start > 0) {
      seekTo(start);
    }
  }, [seekTo]);

  return null;
}

/**
 * Child component that wires the MediaElement output into a Tone.js effect chain.
 * Must be rendered inside MediaElementProvider to access playoutRef.
 *
 * Uses the global AudioContext shared with Tone.js — no separate context needed.
 * Bridge pattern: native GainNode → Tone.Gain.input (native→native) → Tone effect chain
 */
function EffectWiring() {
  // `isReady` turns true when the player exists and its media has loaded;
  // it is what makes this effect run again once `playoutRef` is set.
  const { playoutRef, isReady } = useMediaElementTrack();
  const audioContext = getGlobalAudioContext();

  // Wire the effect chain after the AudioContext is running (user gesture).
  // Tone.js is dynamically imported to avoid AudioWorklet errors on page load.
  useEffect(() => {
    const outputNode = playoutRef.current?.outputNode;
    if (!outputNode) return;

    let bridge: ToneNs.Gain | undefined;
    let crusher: ToneNs.BitCrusher | undefined;
    let disposed = false;

    const wireEffect = async () => {
      try {
        const Tone = await import('tone');
        if (disposed) return;

        bridge = new Tone.Gain(1);
        crusher = new Tone.BitCrusher({ bits: 4, wet: 1 });

        // Disconnect native output from default destination
        outputNode.disconnect();

        // Native → native connection (outputNode → bridge.input)
        outputNode.connect(bridge.input);

        // Tone → Tone chain (bridge → crusher → destination)
        bridge.chain(crusher, Tone.getDestination());
      } catch (err) {
        console.warn('[waveform-playlist] EffectWiring: wireEffect() failed: ' + String(err));
        try {
          outputNode.connect(audioContext.destination);
        } catch {
          // Already connected or disposed
        }
      }
    };

    // Wait for user gesture (Play click) to resume the AudioContext.
    const onStateChange = () => {
      if (audioContext.state === 'running') {
        audioContext.removeEventListener('statechange', onStateChange);
        wireEffect();
      }
    };

    if (audioContext.state === 'running') {
      wireEffect();
    } else {
      audioContext.addEventListener('statechange', onStateChange);
    }

    return () => {
      disposed = true;
      audioContext.removeEventListener('statechange', onStateChange);
      if (bridge) {
        try {
          outputNode.disconnect();
        } catch (err) {
          console.warn('[waveform-playlist] EffectWiring cleanup: disconnect failed: ' + String(err));
        }
        try {
          outputNode.connect(audioContext.destination);
        } catch (err) {
          console.warn('[waveform-playlist] EffectWiring cleanup: reconnect failed: ' + String(err));
        }
      }
      crusher?.dispose();
      bridge?.dispose();
    };
  }, [playoutRef, audioContext, isReady]);

  return null;
}

/**
 * MediaElementExample
 *
 * Demonstrates the MediaElementProvider for single-track playback
 * with pitch-preserving playback rate control.
 *
 * Shows three independent players:
 * 1. Default playhead (simple vertical line)
 * 2. Custom playhead with triangle marker (PlayheadWithMarker)
 * 3. Tone.js BitCrusher effect via native→Tone bridge
 */
export function MediaElementExample() {
  const { theme } = useDocusaurusTheme();
  const [trackConfigs, setTrackConfigs] = useState<Array<{ source: string; waveformData: any; name: string } | null>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [preservesPitch, setPreservesPitch] = useState(true);

  // Load BBC peaks files and build track configs
  useEffect(() => {
    const loadAllPeaks = async () => {
      try {
        const results = await Promise.all(
          AUDIO_CONFIGS.map(config => loadWaveformData(config.peaksSrc))
        );
        setTrackConfigs(
          AUDIO_CONFIGS.map((config, i) => ({
            source: config.source,
            waveformData: results[i],
            name: config.name,
          }))
        );
        setLoading(false);
      } catch (err) {
        console.error('Error loading peaks:', err);
        setError(err instanceof Error ? err.message : 'Failed to load peaks');
        setLoading(false);
      }
    };

    loadAllPeaks();
  }, []);

  if (loading) {
    return (
      <Container>
        <div style={{ padding: '2rem', textAlign: 'center' }}>
          Loading waveform data...
        </div>
      </Container>
    );
  }

  if (error) {
    return (
      <Container>
        <div style={{ padding: '2rem', color: 'var(--wfpl-danger-text, #af272b)' }}>
          Error: {error}
        </div>
      </Container>
    );
  }

  return (
    // The three players are drawn alike: one set of view options above their providers.
    <WaveformViewOptions waveHeight={120} barWidth={2} barGap={0}>
      <Container>
        {trackConfigs[0] && (
          <Section>
            <SectionLabel>Default Playhead</SectionLabel>
            <MediaElementProvider
              track={trackConfigs[0]}
              samplesPerPixel={512}
              theme={theme}
              preservesPitch={preservesPitch}
            >
              <StartAtQueryTime />
              <PlaybackControls />
              <Controls style={{ marginTop: '-0.5rem' }}>
                <ControlGroup>
                  <Label>Preserve Pitch:</Label>
                  <SpeedButton
                    $active={preservesPitch}
                    onClick={() => setPreservesPitch(true)}
                  >
                    On
                  </SpeedButton>
                  <SpeedButton
                    $active={!preservesPitch}
                    onClick={() => setPreservesPitch(false)}
                  >
                    Off
                  </SpeedButton>
                </ControlGroup>
              </Controls>
              <WaveformViewOptions timelineLabel="Default playhead">
                <MediaElementWaveformRoot>
                  <WaveformTracks />
                  <WaveformSelection />
                  <WaveformPlayhead />
                </MediaElementWaveformRoot>
              </WaveformViewOptions>
            </MediaElementProvider>
          </Section>
        )}

        {trackConfigs[1] && (
          <Section>
            <SectionLabel>Custom Playhead (PlayheadWithMarker) + Timescale</SectionLabel>
            <MediaElementProvider
              track={trackConfigs[1]}
              samplesPerPixel={512}
              theme={{ ...theme, playheadColor: '#00bcd4' }}
            >
              <PlaybackControls />
              <WaveformViewOptions timelineLabel="Custom playhead">
                <MediaElementWaveformRoot>
                  <WaveformTimescale />
                  <WaveformTracks />
                  <WaveformSelection />
                  <WaveformPlayhead renderPlayhead={PlayheadWithMarker} />
                </MediaElementWaveformRoot>
              </WaveformViewOptions>
            </MediaElementProvider>
          </Section>
        )}

        {trackConfigs[0] && (
          <Section>
            <SectionLabel>Tone.js Effect (BitCrusher via native→Tone bridge)</SectionLabel>
            <MediaElementProvider
              track={trackConfigs[0]}
              audioContext={getGlobalAudioContext()}
              samplesPerPixel={512}
              theme={theme}
            >
              <EffectWiring />
              <PlaybackControls />
              <WaveformViewOptions timelineLabel="Tone.js effect">
                <MediaElementWaveformRoot>
                  <WaveformTracks />
                  <WaveformSelection />
                  <WaveformPlayhead />
                </MediaElementWaveformRoot>
              </WaveformViewOptions>
            </MediaElementProvider>
          </Section>
        )}
      </Container>
    </WaveformViewOptions>
  );
}
