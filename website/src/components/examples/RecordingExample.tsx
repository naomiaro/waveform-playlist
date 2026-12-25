/**
 * Recording Example
 *
 * Demonstrates multi-track recording functionality:
 * - Live microphone recording with real-time waveform
 * - Multiple track recording
 * - Drag & drop audio file import
 * - VU meter for input level monitoring
 * - Recording starts at the cursor and replaces what the take overlaps (punch-in)
 * - Auto-scroll keeps recording in view
 * - The library's Play/Pause and Stop buttons, and Space and Escape, end the
 *   take together with playback; Record waits until nothing plays
 */

import React, { useState, useEffect, useCallback, useRef, useMemo, useSyncExternalStore } from 'react';
import styled from 'styled-components';
import { Theme, Button, Text } from '@radix-ui/themes';
import '@radix-ui/themes/styles.css';
import { audioTrack, createTrack, ignoreHeldEnter } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';
import {
  AudioPosition,
  PlayPauseButton,
  RewindButton,
  StopButton,
  usePlaybackControls,
  KeyboardShortcuts,
  useAudioSettings,
  useDisplaySettings,
  useZoom,
  useIsPlaying,
  WaveformTimescale,
  WaveformTracks,
  WaveformClipHeaders,
  WaveformSelection,
  WaveformPlayhead,
  WaveformViewOptions,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  ClipInteractionProvider,
  useEditorControls,
  useSelectedTrackId,
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
  DefaultTrackControls,
  TrackRemoveButton,
  WaveformRecordingPreview,
  useCreateArrangement,
  useArrangementTracks,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { ExportWavButton, useOutputMeter } from '@waveform-playlist/browser/tone';
import { useIntegratedRecording } from '@waveform-playlist/recording';

// The width of the controls column: given to the controls part, and used by
// the recording auto-scroll below.
const TRACK_CONTROLS_WIDTH = 200;
import {
  RecordButton,
  MicrophoneSelector,
} from './RecordingControls';
import { SegmentedVUMeter, BaseControlButton } from '@waveform-playlist/ui-components';
import { useDocusaurusTheme } from '../../hooks/useDocusaurusTheme';
import { MicrophoneIcon, SpeakerHighIcon } from '@phosphor-icons/react';
import { FileDropZone } from '../FileDropZone';
import { FailedDropsAlert, useFailedDrops } from './FailedDrops';
import { addUserTracks } from './addUserTracks';

const Container = styled.div`
  max-width: 1400px;
  margin: 0 auto;

  /* Radix Themes rings a focused button in a light blue (--focus-8) that is
     under 3:1 on the light page: the browser's own ring, as the editor's
     controls use. */
  .rt-BaseButton:focus-visible {
    outline: revert;
    outline-offset: revert;
  }
`;

const StyledDropZone = styled(FileDropZone)`
  margin-bottom: 1.5rem;
`;

// --- DAW Toolbar ---

const Toolbar = styled.div`
  background: var(--color-surface);
  border: 1px solid var(--gray-6);
  border-radius: 6px;
  margin-bottom: 1.5rem;
  display: flex;
  align-items: center;
  min-height: 44px;
  overflow: hidden;
`;

const ToolbarSection = styled.div<{ $grow?: boolean; $noBorder?: boolean }>`
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 8px;
  border-right: ${(props) => (props.$noBorder ? 'none' : '1px solid var(--gray-5)')};
  ${(props) => props.$grow && 'flex: 1; min-width: 0; overflow: hidden;'}
  white-space: nowrap;
  flex-shrink: 0;
  ${(props) => props.$grow && 'flex-shrink: 1;'}
`;

const LatencyField = styled.label`
  display: flex;
  align-items: center;
  gap: 6px;
  font-family: 'Courier New', Monaco, monospace;
  font-size: 0.6875rem;
  font-weight: 600;
  color: var(--gray-11);
  text-transform: uppercase;
  white-space: nowrap;
`;

const LatencyInput = styled.input`
  width: 64px;
  padding: 3px 6px;
  background: var(--color-surface);
  border: 1px solid var(--gray-6);
  border-radius: 4px;
  color: var(--gray-12);
  font-family: 'Courier New', Monaco, monospace;
  font-size: 0.75rem;
`;

const MeterLabel = styled.span`
  font-family: 'Courier New', Monaco, monospace;
  font-size: 0.6875rem;
  font-weight: 600;
  color: var(--gray-11);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  min-width: 28px;
  user-select: none;
`;

const MeterChannel = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

const MeterGroup = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex-shrink: 0;
`;

const BottomBar = styled.div`
  background: var(--color-surface);
  border: 1px solid var(--gray-6);
  border-radius: 6px;
  padding: 6px 12px;
  margin-bottom: 1.5rem;
  display: flex;
  align-items: center;
  justify-content: center;
`;

const ErrorBanner = styled.div`
  background: var(--red-3);
  border: 1px solid var(--red-6);
  border-radius: 6px;
  padding: 8px 12px;
  margin-bottom: 1rem;
`;



// Inner component that uses playlist context
interface RecordingControlsInnerProps {
  arrangement: Arrangement;
  selectedTrackId: string | null;
  setSelectedTrackId: (id: string | null) => void;
  onAddTrack: () => void;
  roundTripLatency: number | undefined;
  setRoundTripLatency: (seconds: number | undefined) => void;
}

const RecordingControlsInner: React.FC<RecordingControlsInnerProps> = ({
  arrangement,
  selectedTrackId,
  setSelectedTrackId,
  onAddTrack,
  roundTripLatency,
  setRoundTripLatency,
}) => {
  const { isPlaying, isStarting } = useIsPlaying();
  const { sampleRate } = useAudioSettings();
  const { isAutomaticScroll } = useDisplaySettings();
  const { samplesPerPixel } = useZoom();
  const { getScrollContainers, play, seekTo } = usePlaybackControls();
  const { setSelectedTrackId: setProviderSelectedTrackId } = useEditorControls();
  const { selectedTrackId: providerSelectedTrackId } = useSelectedTrackId();
  const trackCount = useArrangementTracks(arrangement).length;
  // Dropped files that could not be decoded: their tracks are removed, the list stays
  const failedDrops = useFailedDrops(arrangement);

  // Sync local → provider when local state changes (e.g. auto-create track)
  useEffect(() => {
    setProviderSelectedTrackId(selectedTrackId);
  }, [selectedTrackId, setProviderSelectedTrackId]);

  // Sync provider → local when user clicks a track in the waveform area.
  // Only react to provider changes (not local), to avoid overwriting local
  // state with stale provider values during auto-create track flows.
  const prevProviderTrackIdRef = useRef(providerSelectedTrackId);
  useEffect(() => {
    if (providerSelectedTrackId !== prevProviderTrackIdRef.current) {
      prevProviderTrackIdRef.current = providerSelectedTrackId;
      setSelectedTrackId(providerSelectedTrackId);
    }
  }, [providerSelectedTrackId, setSelectedTrackId]);

  // Flag to auto-start recording after creating a new track
  const [shouldAutoStartRecording, setShouldAutoStartRecording] = useState(false);

  // Integrated recording hook
  const {
    isRecording,
    meter: inputMeter,
    progress: recordingProgress,
    devices,
    hasLabels,
    selectedDevice,
    stream,
    startRecording,
    stopRecording,
    requestMicAccess,
    changeDevice,
    error,
    recordingTrackId,
    recordingStartSample,
  } = useIntegratedRecording(arrangement, selectedTrackId, {
    channelCount: 2,
  });
  // A microphone is open while the hook holds a stream.
  const micOpen = stream !== null;

  // Sample rate info — flag potential resampling between mic and AudioContext
  const micSampleRate = stream?.getAudioTracks()[0]?.getSettings()?.sampleRate ?? null;
  const ctxSampleRate = sampleRate;
  const isResampling = micSampleRate != null && ctxSampleRate > 0 && micSampleRate !== ctxSampleRate;

  // Output meter for master bus
  const { meter: outputMeter } = useOutputMeter({ channelCount: 2, isPlaying });

  // No microphone is opened on load: the visitor enables one, or chooses one
  // from the list when the browser already names the devices (#945).

  // Start recording and playback together (overdub). The take is on the
  // arrangement from here on: its track plays muted, and Play/Pause and Stop
  // end it with playback. The take first, then play(): a take does not start
  // while the playlist plays.
  const startRecordingWithPlayback = useCallback(async () => {
    // A take runs, or is still starting.
    if (arrangement.takes.length > 0) return;
    // False: no microphone or track, a worklet that failed, or a Stop meanwhile
    if (!(await startRecording())) return;
    // Playback, so that the playhead advances and the other tracks are heard
    await play();
  }, [arrangement, startRecording, play]);

  // Auto-start recording when a new track is created and selected
  useEffect(() => {
    if (shouldAutoStartRecording && selectedTrackId) {
      setShouldAutoStartRecording(false);
      startRecordingWithPlayback();
    }
  }, [shouldAutoStartRecording, selectedTrackId, startRecordingWithPlayback]);

  // A take is starting or recording, as the arrangement says; `isRecording` is
  // true from its capture until it is saved.
  const subscribeToTakes = useCallback(
    (onChange: () => void) => arrangement.subscribe(onChange),
    [arrangement]
  );
  const readTakes = () => arrangement.takes;
  const hasTake = useSyncExternalStore(subscribeToTakes, readTakes, readTakes).length > 0;

  // Whether a take can start: a microphone, no take, and nothing playing or about to.
  const canRecord = micOpen && !hasTake && !isRecording && !isPlaying && !isStarting;

  const handleRecordClick = (e: React.MouseEvent) => {

    // Shift+click: always create a new track (like Shift+R)
    if (e.shiftKey) {
      setShouldAutoStartRecording(true);
      onAddTrack();
      return;
    }

    // Auto-create track if none selected
    if (!selectedTrackId) {
      setShouldAutoStartRecording(true);
      onAddTrack();
      return;
    }

    // Track is selected, start recording immediately
    startRecordingWithPlayback();
  };

  // Shift+R: always create a new track and record on it
  const handleForceNewTrackRecord = useCallback(() => {
    if (!canRecord) return;
    setShouldAutoStartRecording(true);
    onAddTrack();
  }, [canRecord, onAddTrack]);

  // R: record on selected track (auto-create if none selected)
  const handleRecordShortcut = useCallback(() => {
    if (!canRecord) return;

    if (!selectedTrackId) {
      setShouldAutoStartRecording(true);
      onAddTrack();
      return;
    }

    startRecordingWithPlayback();
  }, [canRecord, selectedTrackId, onAddTrack, startRecordingWithPlayback]);

  // Space, Escape and 0 are the preset's
  const recordShortcuts = useMemo(() => [
    {
      key: 'r',
      shiftKey: true,
      action: handleForceNewTrackRecord,
      description: 'Create new track and record',
      preventDefault: true,
    },
    {
      key: 'r',
      shiftKey: false,
      action: handleRecordShortcut,
      description: 'Record on selected track',
      preventDefault: true,
    },
  ], [handleRecordShortcut, handleForceNewTrackRecord]);

  // Auto-scroll to keep recording in view. The take's progress is a source
  // (it changes every animation frame), so this follows it with a
  // subscription and writes scrollLeft directly instead of re-rendering.
  useEffect(() => {
    if (recordingStartSample === null || !isAutomaticScroll) return;

    const bufferZone = 100;

    // Every view under the provider. The track controls are beside the
    // scrolling element, not in it: its clientWidth is the timeline's.
    const follow = ({ duration }: { duration: number }) => {
      const recordingEndSample = recordingStartSample + Math.floor(duration * sampleRate);
      const recordingEndPixel = Math.floor(recordingEndSample / samplesPerPixel);

      for (const scrollContainer of getScrollContainers()) {
        const visibleEnd = scrollContainer.scrollLeft + scrollContainer.clientWidth;
        if (recordingEndPixel > visibleEnd - bufferZone) {
          const targetScroll = recordingEndPixel - scrollContainer.clientWidth + bufferZone;
          scrollContainer.scrollLeft = Math.max(0, targetScroll);
        }
      }
    };

    follow(recordingProgress.getSnapshot());
    return recordingProgress.subscribe(follow);
  }, [isAutomaticScroll, recordingProgress, recordingStartSample, sampleRate, samplesPerPixel, getScrollContainers]);

  // Handle dropped/selected audio files: one track per file, named after the
  // file without its extension; the arrangement loads each one
  const handleFiles = useCallback(
    (files: File[]) => {
      const audioFiles = files.filter(file => file.type.startsWith('audio/'));
      addUserTracks(arrangement, audioFiles.map((file) => audioTrack({ src: file })));
    },
    [arrangement]
  );

  const handleRemoveTrack = useCallback(
    async (trackId: string) => {
      const trackToRemove = arrangement.getTracks().find((track) => track.id === trackId);
      if (!trackToRemove) return;

      // Stop recording if we're removing the track being recorded to
      // Must await so the recorded clip is saved before the track is removed
      // (the track the take was started on, which need not be the selected one).
      if (isRecording && trackToRemove.id === recordingTrackId) {
        await stopRecording();
      }

      // Clear selection if removed track was selected
      if (trackToRemove.id === selectedTrackId) {
        setSelectedTrackId(null);
      }

      arrangement.removeTrack(trackId);

      // When the timeline is emptied, send the playhead home. Otherwise the
      // stale playhead position (e.g. the end of a prior recording) persists, so
      // the next recording would start from there instead of 0 — and the playhead
      // would be parked off-screen, making the progress bar appear frozen.
      if (arrangement.getTracks().length === 0) {
        seekTo(0);
      }
    },
    [
      arrangement,
      selectedTrackId,
      setSelectedTrackId,
      isRecording,
      recordingTrackId,
      stopRecording,
      seekTo,
    ]
  );

  return (
    <>
      <KeyboardShortcuts playback additionalShortcuts={recordShortcuts} />
      {error && (
        <ErrorBanner>
          <Text size="2" color="red">
            Error: {error.message}
          </Text>
        </ErrorBanner>
      )}

      {/* DAW Toolbar — single row */}
      <Toolbar>
        {/* Transport */}
        <ToolbarSection>
          <RewindButton />
          <PlayPauseButton />
          <RecordButton
            isRecording={isRecording}
            onClick={handleRecordClick}
            unavailable={!canRecord}
          />
          <StopButton />
        </ToolbarSection>

        {/* Mic selector */}
        <ToolbarSection>
          {/* Before a first grant the browser names no device: Enable Mic opens
              the default one (the browser's prompt). Once the devices are named,
              choosing one opens only that microphone. */}
          {!micOpen && !hasLabels ? (
            <Button size="1" variant="soft" color="blue" highContrast onClick={requestMicAccess} onKeyDown={ignoreHeldEnter}>
              <MicrophoneIcon size={14} weight="light" /> Enable Mic
            </Button>
          ) : (
            <MicrophoneSelector
              devices={devices}
              selectedDeviceId={selectedDevice}
              onDeviceChange={changeDevice}
              disabled={isRecording}
              hint={
                micSampleRate != null ? (
                  <>
                    <MicrophoneIcon size={10} weight="bold" /> {micSampleRate}Hz &rarr;{' '}
                    <SpeakerHighIcon size={10} weight="bold" /> {ctxSampleRate}Hz
                    {isResampling && ' (resampling)'}
                  </>
                ) : undefined
              }
            />
          )}
        </ToolbarSection>

        {/* The round trip the user measured (seconds) */}
        <ToolbarSection>
          <LatencyField title="The round trip you measured, output and input together, in seconds. Takes skip it at their start. Leave empty for the output latency the browser reports.">
            Round&nbsp;trip&nbsp;(s)
            <LatencyInput
              type="number"
              step="0.001"
              min="0"
              placeholder="auto"
              value={roundTripLatency ?? ''}
              disabled={isRecording}
              onChange={(e) =>
                setRoundTripLatency(e.target.value === '' ? undefined : Number(e.target.value))
              }
            />
          </LatencyField>
        </ToolbarSection>

        {/* Meters */}
        <ToolbarSection $grow>
          <MeterGroup>
            <MeterChannel>
              <MicrophoneIcon size={12} weight="bold" style={{ color: 'var(--gray-11)', flexShrink: 0 }} />
              <MeterLabel>In</MeterLabel>
              <SegmentedVUMeter
                meter={inputMeter}
                orientation="horizontal"
                segmentCount={40}
                segmentWidth={14}
                segmentHeight={4}
                segmentGap={1}
                dBRange={[-50, 0]}
                coloredInactive
                labelColor="var(--gray-11)"
              />
            </MeterChannel>
            <MeterChannel>
              <SpeakerHighIcon size={12} weight="bold" style={{ color: 'var(--gray-11)', flexShrink: 0 }} />
              <MeterLabel>Out</MeterLabel>
              <SegmentedVUMeter
                meter={outputMeter}
                orientation="horizontal"
                segmentCount={40}
                segmentWidth={14}
                segmentHeight={4}
                segmentGap={1}
                coloredInactive
              />
            </MeterChannel>
          </MeterGroup>
        </ToolbarSection>

        <ToolbarSection $noBorder>
          <BaseControlButton onClick={onAddTrack} onKeyDown={ignoreHeldEnter}>
            + New Track
          </BaseControlButton>
          <ExportWavButton
            label="Export"
            filename="recording"
          />
        </ToolbarSection>
      </Toolbar>

      {/* Waveform */}
      <ClipInteractionProvider>
        <WaveformViewOptions waveHeight={100} barWidth={1} barGap={0}>
          <WaveformRoot>
            <WaveformTimescale />
            <WaveformLoopRegion />
            <WaveformTrackControls width={TRACK_CONTROLS_WIDTH}>
              <DefaultTrackControls />
              <TrackRemoveButton onRemove={handleRemoveTrack} />
            </WaveformTrackControls>
            <WaveformTracks>
              <WaveformClipHeaders />
              {recordingTrackId !== null && recordingStartSample !== null ? (
                <WaveformRecordingPreview
                  recordingState={{
                    isRecording: true,
                    // The track the take was started on: selecting another
                    // track mid-take does not move it.
                    trackId: recordingTrackId,
                    // Where the take began, which is where its clip lands.
                    startSample: recordingStartSample,
                    // A source, not values: only the preview clip follows the
                    // take frame by frame; this component does not re-render.
                    progress: recordingProgress,
                    bits: 16,
                  }}
                />
              ) : null}
            </WaveformTracks>
            <WaveformSelection />
            <WaveformPlayhead />
          </WaveformRoot>
        </WaveformViewOptions>
      </ClipInteractionProvider>

      {/* Position display — bottom bar */}
      <BottomBar>
        <AudioPosition />
      </BottomBar>

      {trackCount === 0 && (
        <div style={{ padding: '3rem', color: 'var(--gray-11)', textAlign: 'center' }}>
          <Text size="2">
            Click &quot;+ New Track&quot; in the toolbar to add a track, then start recording!
          </Text>
        </div>
      )}

      {/* Drop Zone */}
      <StyledDropZone
        accept="audio/*"
        onFiles={handleFiles}
        fileFilter={(f) => f.type.startsWith('audio/')}
        label="Drop audio files or click to browse"
        dragLabel="Drop audio files here"
      />
      <FailedDropsAlert drops={failedDrops} />
    </>
  );
};

// Main component
export function RecordingExample() {
  const { theme, isDarkMode: isDark } = useDocusaurusTheme();
  // Starts empty: a take lands on a track the page adds (or a dropped file's)
  const arrangement = useCreateArrangement();
  // In seconds; undefined: takes skip the output latency the browser reports.
  // A change reaches the running adapter, for the next take.
  const [roundTripLatency, setRoundTripLatency] = useState<number | undefined>(undefined);
  const createAdapter = useToneAdapter({ sampleRate: 48000, roundTripLatency });
  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);

  // addTrack is synchronous: a take started right after finds the track
  const handleAddTrack = useCallback(() => {
    const newTrack = createTrack({
      name: `Track ${arrangement.getTracks().length + 1}`,
      clips: [],
      muted: false,
      soloed: false,
      volume: 1.0,
      pan: 0,
    });
    // The user's "new track": one undo step (#994: an add is none unless asked)
    arrangement.addTrack(newTrack, { undoable: true });
    setSelectedTrackId(newTrack.id);
  }, [arrangement]);

  return (
    <Theme appearance={isDark ? 'dark' : 'light'} accentColor="blue" grayColor="slate" radius="medium">
      <Container>
        <WebAudioProvider
          arrangement={arrangement}
          createAdapter={createAdapter}
          sampleRate={48000}
          samplesPerPixel={1024}
          zoomLevels={[256, 512, 1024, 2048, 4096]}
          automaticScroll
          theme={theme}
        >
          <RecordingControlsInner
            arrangement={arrangement}
            selectedTrackId={selectedTrackId}
            setSelectedTrackId={setSelectedTrackId}
            onAddTrack={handleAddTrack}
            roundTripLatency={roundTripLatency}
            setRoundTripLatency={setRoundTripLatency}
          />
        </WebAudioProvider>
      </Container>
    </Theme>
  );
}
