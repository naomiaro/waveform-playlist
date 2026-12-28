/**
 * MIDI Playback Example
 *
 * Demonstrates loading a .mid file via @dawcore/midi.
 * Users can drop additional .mid files or click to browse.
 */

import { sitePath } from '../../utils/sitePath';
import React from 'react';
import styled from 'styled-components';
import {
  PlayPauseButton,
  StopButton,
  ClearAllButton,
  AudioPosition,
  KeyboardShortcuts,
  usePlaybackControls,
  useDisplaySettings,
  WaveformTimescale,
  WaveformTracks,
  WaveformSelection,
  WaveformPlayhead,
  WaveformViewOptions,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
  DefaultTrackControls,
  TrackRemoveButton,
  useCreateArrangement,
  useArrangementTracks,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import type { WaveformTheme } from '@waveform-playlist/ui-components';
import { FORCED_COLORS_QUERY, FORCED_SYSTEM_COLORS, audioTrack, ignoreHeldEnter } from '@waveform-playlist/core';
import { addMidiTracks, loadMidiTracks } from '@dawcore/midi';
import { useDocusaurusTheme } from '../../hooks/useDocusaurusTheme';
import { FileDropZone } from '../FileDropZone';
import {
  ALERT_SAYS_FAILED_DROPS,
  FailedDropsAlert,
  useFailedDrops,
  type FailedDrop,
} from './FailedDrops';
import { addUserTracks } from './addUserTracks';
import { errorMessage, useBaseMidi, useSoundFontCache } from './midiLoading';

const darkThemeOverrides: Partial<WaveformTheme> = {
  waveformDrawMode: 'inverted',
  waveOutlineColor: {
    type: 'linear',
    direction: 'vertical',
    stops: [
      { offset: 0, color: '#d4a574' },
      { offset: 0.5, color: '#c49a6c' },
      { offset: 1, color: '#d4a574' },
    ],
  },
  waveFillColor: '#1a1612',
  waveProgressColor: 'rgba(100, 70, 40, 0.5)',
  selectedWaveOutlineColor: {
    type: 'linear',
    direction: 'vertical',
    stops: [
      { offset: 0, color: '#e8c090' },
      { offset: 0.5, color: '#d4a87c' },
      { offset: 1, color: '#e8c090' },
    ],
  },
  selectedWaveFillColor: '#241c14',
  tracksBackgroundColor: '#0d0d14',
};

const lightThemeOverrides: Partial<WaveformTheme> = {
  waveformDrawMode: 'normal',
  waveOutlineColor: '#f5f5f5',
  waveFillColor: {
    type: 'linear',
    direction: 'vertical',
    stops: [
      { offset: 0, color: '#3d8b8b' },
      { offset: 0.5, color: '#2a7070' },
      { offset: 1, color: '#3d8b8b' },
    ],
  },
  waveProgressColor: 'rgba(42, 112, 112, 0.3)',
  selectedWaveOutlineColor: '#e8e8e8',
  selectedWaveFillColor: {
    type: 'linear',
    direction: 'vertical',
    stops: [
      { offset: 0, color: '#4a9e9e' },
      { offset: 0.5, color: '#3d8b8b' },
      { offset: 1, color: '#4a9e9e' },
    ],
  },
  tracksBackgroundColor: '#1a1a2e',
};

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

const Container = styled.div`
  max-width: 1400px;
  margin: 0 auto;
`;

const ToggleGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 1rem;
  margin-left: auto;
`;

const ToggleLabel = styled.label`
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  cursor: pointer;
  font-size: 0.875rem;
  color: var(--ifm-color-emphasis-700, #495057);
  user-select: none;
`;

const ToggleSwitch = styled.button.attrs({ type: 'button', role: 'switch' })<{ $active: boolean }>`
  position: relative;
  width: 42px;
  height: 24px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 12px;
  cursor: pointer;
  /* The track against the page and the thumb against the track, 3:1 or more in
     both themes: text colours for the track, the page's for the thumb */
  background: ${(props) =>
    props.$active
      ? 'var(--wfpl-primary-text, #c92a2a)'
      : 'var(--ifm-font-color-secondary, #525860)'};
  transition: background 0.2s;

  &::after {
    content: '';
    position: absolute;
    top: 1px;
    left: ${(props) => (props.$active ? '19px' : '1px')};
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--ifm-color-emphasis-0, white);
    transition: left 0.2s;
  }

  /* Forced colours take both backgrounds away: on is filled, off an outline */
  @media ${FORCED_COLORS_QUERY} {
    forced-color-adjust: none;
    border-color: ${(props) => (props.$active ? FORCED_SYSTEM_COLORS.pressedFill : 'CanvasText')};
    background: ${(props) => (props.$active ? FORCED_SYSTEM_COLORS.pressedFill : 'Canvas')};

    &::after {
      background: ${(props) => (props.$active ? FORCED_SYSTEM_COLORS.pressedText : 'CanvasText')};
    }

    &:focus-visible {
      outline: 2px solid ${FORCED_SYSTEM_COLORS.focusRing};
      outline-offset: 2px;
    }
  }
`;

const InfoBanner = styled.div`
  padding: 0.75rem 1rem;
  margin-bottom: 1rem;
  border-radius: 0.5rem;
  background: var(--ifm-color-emphasis-100, #f1f3f5);
  border: 1px solid var(--ifm-color-emphasis-200, #e9ecef);
  font-size: 0.85rem;
  color: var(--ifm-color-emphasis-700, #495057);
`;

const LoadingOverlay = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 3rem;
  text-align: center;
  color: var(--ifm-color-emphasis-700, #606770);
  font-size: 0.9rem;
  gap: 0.5rem;
`;


const StyledDropZone = styled(FileDropZone)`
  margin-top: 1rem;
`;

function AutoScrollToggle() {
  const { isAutomaticScroll } = useDisplaySettings();
  const { setAutomaticScroll } = usePlaybackControls();

  return (
    <ToggleLabel>
      Auto-scroll
      <ToggleSwitch
        $active={isAutomaticScroll}
        aria-checked={isAutomaticScroll}
        onClick={() => setAutomaticScroll(!isAutomaticScroll)}
      />
    </ToggleLabel>
  );
}

const BASE_MIDI_SRC = sitePath('/media/midi/RedHotChiliPeppers-Otherside.mid');

function isMidiFile(file: File): boolean {
  // Check MIME type first, fall back to extension
  if (file.type === 'audio/midi' || file.type === 'audio/x-midi') return true;
  return /\.(mid|midi)$/i.test(file.name);
}

function isAudioFile(file: File): boolean {
  return file.type.startsWith('audio/') && !isMidiFile(file);
}

const fileBaseName = (file: File): string => file.name.replace(/\.[^/.]+$/, '');

export function MidiExample() {
  const { theme, isDarkMode } = useDocusaurusTheme();
  const gradientTheme = isDarkMode ? darkThemeOverrides : lightThemeOverrides;
  const [useSoundFont, setUseSoundFont] = React.useState(true);

  // Starts empty; the page's .mid file is added once it has loaded, and the
  // provider is rendered only then, so "ready" means the MIDI is in
  const arrangement = useCreateArrangement();
  const baseMidi = useBaseMidi(arrangement, BASE_MIDI_SRC);
  const trackCount = useArrangementTracks(arrangement).length;
  // Dropped audio files that could not be decoded: their tracks are removed, the list stays
  const failedAudioDrops = useFailedDrops(arrangement);
  // Dropped .mid files that could not be read
  const [failedMidiDrops, setFailedMidiDrops] = React.useState<readonly FailedDrop[]>([]);
  const failedDrops = React.useMemo(
    () => [...failedAudioDrops, ...failedMidiDrops],
    [failedAudioDrops, failedMidiDrops]
  );

  // Aborts the loads of dropped .mid files when the page unmounts
  const dropsAbortRef = React.useRef<AbortController | null>(null);
  React.useEffect(() => {
    const controller = new AbortController();
    dropsAbortRef.current = controller;
    return () => controller.abort();
  }, []);

  const soundFontUrl = useSoundFont
    ? sitePath('/media/soundfont/A320U.sf2')
    : undefined;
  const {
    cache: soundFontCache,
    loading: soundFontLoading,
    error: soundFontError,
  } = useSoundFontCache(soundFontUrl);
  const createAdapter = useToneAdapter({ soundFontCache });

  // A dropped .mid is one undo step, like any added track, and follows the page's tempos
  const addMidiFiles = React.useCallback(
    (files: File[]) => {
      const signal = dropsAbortRef.current?.signal;
      files.forEach((file) => {
        const name = fileBaseName(file);
        loadMidiTracks(file, { name, signal })
          .then((midi) => {
            if (signal?.aborted) return;
            addMidiTracks(arrangement, midi);
          })
          .catch((err: unknown) => {
            if (signal?.aborted) return;
            setFailedMidiDrops((prev) => [...prev, { name, message: errorMessage(err) }]);
          });
      });
    },
    [arrangement]
  );

  // One track per audio file, named after the file without its extension
  const addAudioFiles = React.useCallback(
    (files: File[]) => addUserTracks(arrangement, files.map((file) => audioTrack({ src: file }))),
    [arrangement]
  );

  const handleFiles = React.useCallback(
    (files: File[]) => {
      const midiFiles = files.filter(isMidiFile);
      const audioFiles = files.filter(isAudioFile);
      if (midiFiles.length > 0) addMidiFiles(midiFiles);
      if (audioFiles.length > 0) addAudioFiles(audioFiles);
    },
    [addMidiFiles, addAudioFiles]
  );

  const handleRemoveTrack = React.useCallback(
    (trackId: string) => arrangement.removeTrack(trackId),
    [arrangement]
  );

  // ClearAllButton stops playback first
  const handleClearAll = React.useCallback(() => arrangement.setTracks([]), [arrangement]);

  if (baseMidi.status === 'failed') {
    return (
      <Container>
        <div style={{ padding: '2rem', color: 'var(--wfpl-danger-text, #af272b)' }}>Error loading MIDI: {baseMidi.message}</div>
      </Container>
    );
  }

  // The loading overlay is shown on the first load only
  const isInitialLoad = baseMidi.status === 'loading';

  if (soundFontLoading || isInitialLoad) {
    return (
      <Container>
        <LoadingOverlay>
          {soundFontLoading && <div>Loading SoundFont...</div>}
          {isInitialLoad && <div>Loading MIDI tracks...</div>}
        </LoadingOverlay>
      </Container>
    );
  }

  return (
    <Container>
      <InfoBanner>
        {soundFontError
          ? `SoundFont failed to load: ${soundFontError}. Falling back to PolySynth synthesis.`
          : soundFontCache
            ? 'MIDI tracks use SoundFont sample playback for realistic instrument sounds.'
            : 'MIDI tracks are synthesized in the browser using Tone.js PolySynth. Notes may be dropped when exceeding the polyphony limit.'}
        {trackCount > 0 &&
          ` Showing ${trackCount} individual MIDI track${trackCount !== 1 ? 's' : ''}.`}
      </InfoBanner>

      {trackCount > 0 ? (
        <WebAudioProvider
          arrangement={arrangement}
          createAdapter={createAdapter}
          announcementText={ALERT_SAYS_FAILED_DROPS}
          samplesPerPixel={2048}
          mono
          theme={{ ...theme, ...gradientTheme }}
          automaticScroll
        >
          <KeyboardShortcuts playback />
          <Controls>
            <PlayPauseButton />
            <StopButton />
            <AudioPosition />
            {/* A held Enter flips a switch once. */}
            <ToggleGroup onKeyDown={ignoreHeldEnter}>
              <AutoScrollToggle />
              <ToggleLabel>
                SoundFont
                <ToggleSwitch
                  $active={useSoundFont}
                  aria-checked={useSoundFont}
                  onClick={() => setUseSoundFont((s) => !s)}
                />
              </ToggleLabel>
              <ClearAllButton onClearAll={handleClearAll} />
            </ToggleGroup>
          </Controls>

          <WaveformViewOptions waveHeight={100} progressBarWidth={2}>
            <WaveformRoot>
              <WaveformTimescale />
              <WaveformLoopRegion />
              <WaveformTrackControls>
                <DefaultTrackControls />
                <TrackRemoveButton onRemove={handleRemoveTrack} />
              </WaveformTrackControls>
              <WaveformTracks />
              <WaveformSelection />
              <WaveformPlayhead />
            </WaveformRoot>
          </WaveformViewOptions>
        </WebAudioProvider>
      ) : (
        <LoadingOverlay>
          <div>All tracks removed.</div>
          <div>Drop a .mid or audio file below, or reload to restore defaults.</div>
        </LoadingOverlay>
      )}

      <StyledDropZone
        accept=".mid,.midi,.mp3,.wav,.ogg,.flac,.aac,.m4a"
        onFiles={handleFiles}
        fileFilter={(file: File) => isMidiFile(file) || isAudioFile(file)}
        label="Drop .mid or audio files here to add tracks, or click to browse"
        dragLabel="Drop MIDI or audio files here"
      />
      <FailedDropsAlert drops={failedDrops} role="alert" />
    </Container>
  );
}
