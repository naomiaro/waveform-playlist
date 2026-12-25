import { sitePath } from '../../utils/sitePath';
import React, { useRef, useEffect, useState, useCallback } from 'react';
import styled from 'styled-components';
import { FileDropZone } from '../FileDropZone';

import JSZip from 'jszip';
import { audioTrack, ignoreHeldEnter, type AudioTrackOptions } from '@waveform-playlist/core';
import {
  PlayPauseButton,
  StopButton,
  TimeFormatSelect,
  SelectionTimeInputs,
  AutomaticScrollCheckbox,
  AudioPosition,
  KeyboardShortcuts,
  WaveformTimescale,
  WaveformTracks,
  WaveformSelection,
  WaveformPlayhead,
  WaveformViewOptions,
  useAnnounce,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  LoopButton,
  MasterVolumeControl,
  ZoomInButton,
  ZoomOutButton,
  useTimeline,
  useMixer,
  useTrack,
  TrackName,
  TrackMuteButton,
  TrackSoloButton,
  TrackVolumeSlider,
  TrackRemoveButton,
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
  useCreateArrangement,
  useArrangement,
  useArrangementSources,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import {
  ExportWavButton,
  useDynamicEffects,
  useTrackDynamicEffects,
  useExportWav,
} from '@waveform-playlist/browser/tone';
import {
  Controls,
  Header,
  ButtonGroup,
  BaseControlButton,
  stopUnavailableClicks,
} from '@waveform-playlist/ui-components';
import { useDocusaurusTheme } from '../../hooks/useDocusaurusTheme';
import { EffectRack, TrackEffectControls } from '../effects';
import type { UseTrackDynamicEffectsReturn } from '@waveform-playlist/browser/tone';
import { SourceLoadError } from './SourceLoadError';
import { LoadingBadge, LoadingBadgeFrame } from './LoadingBadge';
import { FailedDropsAlert, useFailedDrops } from './FailedDrops';
import { addUserTracks } from './addUserTracks';

// Track configurations - Albert Kader "Ubiquitous" minimal techno
const audioConfigs: AudioTrackOptions[] = [
  {
    src: sitePath('/media/audio/AlbertKader_Ubiquitous/01_Kick.opus'),
    name: 'Kick',
  },
  {
    src: sitePath('/media/audio/AlbertKader_Ubiquitous/08_Bass.opus'),
    name: 'Bass',
  },
  {
    src: sitePath('/media/audio/AlbertKader_Ubiquitous/02_HiHat1.opus'),
    name: 'HiHat',
  },
  {
    src: sitePath('/media/audio/AlbertKader_Ubiquitous/11_Synth2.opus'),
    name: 'Synth',
  },
];

const Container = styled.div`
  display: flex;
  flex-direction: column;
  gap: 1rem;
`;

const TopBar = styled.div`
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 1rem;
  background: var(--ifm-background-surface-color, #f5f5f5);
  border: 1px solid var(--ifm-color-emphasis-300, #ddd);
  border-radius: 0.25rem;
`;

const ControlsRow = styled.div`
  display: flex;
  gap: 1rem;
  align-items: center;
  flex-wrap: wrap;
`;

const VisualizerWrapper = styled.div`
  width: 100%;
  display: flex;
  justify-content: center;
`;

const VisualizerCanvas = styled.canvas`
  max-width: 100%;
  height: 120px;
  border-radius: 2px;
  background: linear-gradient(180deg, #0d0d0d 0%, #1a1a1a 100%);
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.5);
  border: 1px solid #2a2a2a;
`;

// Aligned on the text, not the centre: under the time inputs is the free space
// of their message.
const TimeControlsBar = styled.div`
  display: flex;
  gap: 1rem;
  align-items: baseline;
  justify-content: center;
  padding: 1rem;
  background: var(--ifm-background-surface-color, #f5f5f5);
  border: 1px solid var(--ifm-color-emphasis-300, #ddd);
  border-radius: 0.25rem;
  flex-wrap: wrap;
`;

const ControlGroup = styled.div`
  display: flex;
  gap: 0.5rem;
  align-items: center;
`;

const ExportOptionsWrapper = styled.div`
  display: flex;
  gap: 0.75rem;
  align-items: center;
  flex-wrap: wrap;
`;

// A line of its own under the export controls, always there and of one
// height: a failure changes its text, never the layout around it.
const ExportStatus = styled.div`
  flex-basis: 100%;
  height: 1.5rem;
  line-height: 1.5rem;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  text-align: center;
  font-size: 0.875rem;
  color: var(--wfpl-danger-text, #af272b);
`;

const ExportSelect = styled.select`
  padding: 0.375rem 0.5rem;
  border: 1px solid var(--ifm-color-emphasis-300, #ddd);
  border-radius: 0.25rem;
  background: var(--ifm-background-color, #fff);
  color: var(--ifm-color-content, #333);
  font-size: 0.875rem;
  cursor: pointer;

  &:focus {
    border-color: var(--ifm-color-primary, #3578e5);
  }
`;

const CheckboxLabel = styled.label`
  display: flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.875rem;
  color: var(--ifm-color-content, #333);
  cursor: pointer;
  white-space: nowrap;
`;

// Beside the inputs, not standing on their line of text.
const Separator = styled.div`
  width: 1px;
  height: 2rem;
  align-self: flex-start;
  background: var(--ifm-color-emphasis-300, #ddd);
`;

const DropZoneHint = styled.span`
  font-size: 0.875rem;
  color: var(--ifm-color-content-secondary, #666);
`;

const StyledDropZone = styled(FileDropZone)`
  margin-top: 1rem;
`;


// Frequency visualizer component that polls for Tone.js analyser
interface FrequencyVisualizerProps {
  analyserRef: React.RefObject<any>;
  isDarkMode?: boolean;
}

const FrequencyVisualizer: React.FC<FrequencyVisualizerProps> = ({ analyserRef, isDarkMode = true }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hasAnalyser, setHasAnalyser] = useState(false);
  const gradientRef = useRef<CanvasGradient | null>(null);

  // Poll for analyser availability
  useEffect(() => {
    const checkAnalyser = setInterval(() => {
      if (analyserRef.current && !hasAnalyser) {
        setHasAnalyser(true);
      }
    }, 100);

    return () => clearInterval(checkAnalyser);
  }, [analyserRef, hasAnalyser]);

  useEffect(() => {
    if (!canvasRef.current || !hasAnalyser || !analyserRef.current) return;

    const canvas = canvasRef.current;
    const canvasCtx = canvas.getContext('2d');
    if (!canvasCtx) return;

    const WIDTH = canvas.width;
    const HEIGHT = canvas.height;
    const scale = Math.floor(window.devicePixelRatio);
    const scaledWidth = WIDTH / scale;
    const scaledHeight = HEIGHT / scale;

    // Reset transform and scale
    canvasCtx.setTransform(1, 0, 0, 1, 0, 0);
    canvasCtx.scale(scale, scale);

    // Create gradient for bars (vertical gradient from bottom to top)
    // Berlin underground / Ampelmännchen color palette
    const barGradient = canvasCtx.createLinearGradient(0, scaledHeight, 0, 0);
    if (isDarkMode) {
      // Industrial Berlin palette - green to amber to red
      barGradient.addColorStop(0, '#2d4a2d');    // Dark green at bottom (quiet)
      barGradient.addColorStop(0.3, '#63C75F');  // Ampelmännchen green
      barGradient.addColorStop(0.5, '#8fa563');  // Olive transition
      barGradient.addColorStop(0.7, '#c49a6c');  // Warm amber
      barGradient.addColorStop(0.85, '#d08070'); // Muted red
      barGradient.addColorStop(1, '#a85050');    // Deep red at top (loud/clipping)
    } else {
      // Light mode - similar palette, slightly muted
      barGradient.addColorStop(0, '#4a6b4a');    // Muted green at bottom
      barGradient.addColorStop(0.3, '#5ab354');  // Green
      barGradient.addColorStop(0.5, '#7a9a5a');  // Olive
      barGradient.addColorStop(0.7, '#b08860');  // Amber
      barGradient.addColorStop(0.85, '#c07060'); // Coral
      barGradient.addColorStop(1, '#a05050');    // Deep red at top
    }
    gradientRef.current = barGradient;

    let animationId: number;

    const draw = () => {
      animationId = requestAnimationFrame(draw);

      if (!analyserRef.current) return;

      // Tone.js Analyser uses getValue() which returns Float32Array of dB values
      const dataArray = analyserRef.current.getValue();
      const bufferLength = dataArray.length;

      // Clear with theme-aware background - industrial dark aesthetic
      if (isDarkMode) {
        // Dark industrial gradient
        const bgGradient = canvasCtx.createLinearGradient(0, 0, 0, scaledHeight);
        bgGradient.addColorStop(0, '#0d0d0d');
        bgGradient.addColorStop(1, '#1a1a1a');
        canvasCtx.fillStyle = bgGradient;
      } else {
        // Light mode - still dark for the visualizer
        const bgGradient = canvasCtx.createLinearGradient(0, 0, 0, scaledHeight);
        bgGradient.addColorStop(0, '#1a1a1a');
        bgGradient.addColorStop(1, '#252525');
        canvasCtx.fillStyle = bgGradient;
      }
      canvasCtx.fillRect(0, 0, scaledWidth, scaledHeight);

      // Draw subtle horizontal grid lines (industrial look)
      canvasCtx.strokeStyle = 'rgba(99, 199, 95, 0.08)'; // Subtle green tint
      canvasCtx.lineWidth = 1;
      for (let y = 0; y < scaledHeight; y += 20) {
        canvasCtx.beginPath();
        canvasCtx.moveTo(0, y);
        canvasCtx.lineTo(scaledWidth, y);
        canvasCtx.stroke();
      }

      // Draw vertical grid lines for frequency bands
      canvasCtx.strokeStyle = 'rgba(99, 199, 95, 0.05)';
      for (let x = 0; x < scaledWidth; x += 50) {
        canvasCtx.beginPath();
        canvasCtx.moveTo(x, 0);
        canvasCtx.lineTo(x, scaledHeight);
        canvasCtx.stroke();
      }

      const barWidth = (scaledWidth / bufferLength) * 2.5;
      const gap = 1;
      let x = 0;

      for (let i = 0; i < bufferLength; i++) {
        // Tone.Analyser FFT mode returns dB values (typically -100 to 0)
        // Normalize to 0-1 range
        const dbValue = dataArray[i];
        const normalized = Math.max(0, Math.min(1, (dbValue + 100) / 100));
        const barHeight = normalized * scaledHeight * 0.9;

        if (barHeight > 1) {
          // Draw bar with gradient
          canvasCtx.fillStyle = gradientRef.current!;

          // Add slight glow effect in dark mode - green tint for Berlin vibe
          if (isDarkMode && barHeight > 20) {
            canvasCtx.shadowColor = 'rgba(99, 199, 95, 0.4)';
            canvasCtx.shadowBlur = 6;
          } else {
            canvasCtx.shadowBlur = 0;
          }

          // Draw rounded bar
          const barX = x;
          const barY = scaledHeight - barHeight;
          const radius = Math.min(barWidth / 2, 3);

          canvasCtx.beginPath();
          canvasCtx.moveTo(barX + radius, barY);
          canvasCtx.lineTo(barX + barWidth - radius, barY);
          canvasCtx.quadraticCurveTo(barX + barWidth, barY, barX + barWidth, barY + radius);
          canvasCtx.lineTo(barX + barWidth, scaledHeight);
          canvasCtx.lineTo(barX, scaledHeight);
          canvasCtx.lineTo(barX, barY + radius);
          canvasCtx.quadraticCurveTo(barX, barY, barX + radius, barY);
          canvasCtx.fill();

          // Reset shadow
          canvasCtx.shadowBlur = 0;
        }

        x += barWidth + gap;
        if (x > scaledWidth) break;
      }

      // Add floor reflection effect - industrial look
      const reflectionGradient = canvasCtx.createLinearGradient(0, scaledHeight - 8, 0, scaledHeight);
      reflectionGradient.addColorStop(0, 'transparent');
      reflectionGradient.addColorStop(1, 'rgba(0, 0, 0, 0.4)');
      canvasCtx.fillStyle = reflectionGradient;
      canvasCtx.fillRect(0, scaledHeight - 8, scaledWidth, 8);

      // Add subtle top edge highlight
      canvasCtx.strokeStyle = 'rgba(99, 199, 95, 0.15)';
      canvasCtx.lineWidth = 1;
      canvasCtx.beginPath();
      canvasCtx.moveTo(0, 0.5);
      canvasCtx.lineTo(scaledWidth, 0.5);
      canvasCtx.stroke();
    };

    draw();

    return () => {
      if (animationId) {
        cancelAnimationFrame(animationId);
      }
    };
  }, [analyserRef, hasAnalyser, isDarkMode]);

  return <VisualizerCanvas ref={canvasRef} width={1000} height={120} />;
};

// The one control of this page's own in a track's panel: the effects of
// that track. It is rendered among the children of <WaveformTrackControls>,
// so useTrack() gives it the track.
const TrackEffectsButton: React.FC<{ effectsManager: UseTrackDynamicEffectsReturn }> = ({
  effectsManager,
}) => {
  const { id, name } = useTrack();
  return <TrackEffectControls trackId={id} trackName={name} effectsManager={effectsManager} />;
};

// Inner component that renders controls and waveform
interface EffectsControlsProps {
  analyserRef: React.RefObject<any>;
  trackEffectsManager: UseTrackDynamicEffectsReturn;
  isDarkMode: boolean;
  onDeleteTrack: (trackId: string) => void;
  createOfflineMasterEffects: () => any;
  isLoading?: boolean;
  loadedCount?: number;
  totalCount?: number;
}

const EffectsControls: React.FC<EffectsControlsProps> = ({
  analyserRef,
  trackEffectsManager,
  isDarkMode,
  onDeleteTrack,
  createOfflineMasterEffects,
  isLoading,
  loadedCount,
  totalCount,
}) => {
  // Export options state
  const [exportMode, setExportMode] = useState<'master' | 'individual' | 'all'>('master');
  const [chosenTrackId, setChosenTrackId] = useState<string | null>(null);
  const [applyEffectsToExport, setApplyEffectsToExport] = useState(true);
  const [isExportingZip, setIsExportingZip] = useState(false);
  // The last export that failed, shown under the export controls
  const [exportError, setExportError] = useState<string | null>(null);
  const [zipProgress, setZipProgress] = useState(0);
  const { tracks: contextTracks } = useTimeline();
  const { trackStates } = useMixer();
  const { exportWav } = useExportWav();
  // The track to export alone: the one chosen, else the first
  const selectedTrack =
    contextTracks.find((track) => track.id === chosenTrackId) ?? contextTracks[0];
  const arrangement = useArrangement();
  const announce = useAnnounce();
  // Dropped files that could not be decoded: their tracks are removed, the list stays
  const failedDrops = useFailedDrops(arrangement);

  // The offline effects functions, left out when "Apply Effects" is off
  // (fades are always exported). Both are stable: they read the chains when
  // the export runs.
  const offlineEffectsFunction = applyEffectsToExport ? createOfflineMasterEffects() : undefined;
  const createOfflineTrackEffects = applyEffectsToExport
    ? trackEffectsManager.createOfflineTrackEffectsFunction
    : undefined;

  // Export all tracks as ZIP
  const handleExportAllAsZip = useCallback(async () => {
    if (contextTracks.length === 0) return;

    setIsExportingZip(true);
    setZipProgress(0);
    setExportError(null);

    let areFilesRendered = false;
    try {
      const zip = new JSZip();
      const totalTracks = contextTracks.length;
      const exportOptions = {
        effectsFunction: offlineEffectsFunction,
        createOfflineTrackEffects,
        autoDownload: false,
      };
      // The mix first, for its length: given to each track, the files are
      // equally long and none of them has to measure the mix.
      const { duration } = await exportWav(contextTracks, trackStates, exportOptions);
      setZipProgress(1 / (totalTracks + 1));

      for (let i = 0; i < totalTracks; i++) {
        const trackName = trackStates[i]?.name || 'track';
        // Sanitize filename; the position keeps two tracks of one name apart
        const safeFilename = `${i + 1}-${trackName.replace(/[^a-z0-9_-]/gi, '_')}`;

        const result = await exportWav(contextTracks, trackStates, {
          ...exportOptions,
          trackId: contextTracks[i].id,
          duration,
        });

        zip.file(`${safeFilename}.wav`, result.blob);
        setZipProgress((i + 2) / (totalTracks + 1));
      }

      areFilesRendered = true;
      // Generate and download the ZIP
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'tracks.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Error exporting tracks as ZIP:', error);
      const message = `ZIP export failed: ${error instanceof Error ? error.message : String(error)}`;
      setExportError(message);
      // The provider announces an exportWav() that failed; packing the files is this page's.
      if (areFilesRendered) announce(message, { assertive: true });
    } finally {
      setIsExportingZip(false);
      setZipProgress(0);
    }
  }, [
    contextTracks,
    trackStates,
    exportWav,
    offlineEffectsFunction,
    createOfflineTrackEffects,
    announce,
  ]);

  const clearExportError = useCallback(() => setExportError(null), []);
  const showExportError = useCallback(
    (error: Error) => setExportError(`Export failed: ${error.message}`),
    []
  );

  // The editor announces the removals that can be undone; this page's cannot
  const removeTrack = useCallback((trackId: string) => {
    const name = arrangement.getTracks().find((track) => track.id === trackId)?.name;
    onDeleteTrack(trackId);
    announce(`Track ${name ?? ''} removed`);
  }, [arrangement, onDeleteTrack, announce]);

  // Handle dropped/selected audio files: one track per file, named after the
  // file without its extension; the arrangement loads each one
  const handleFiles = useCallback((files: File[]) => {
    const audioFiles = files.filter(file => file.type.startsWith('audio/'));
    addUserTracks(arrangement, audioFiles.map((file) => audioTrack({ src: file })));
  }, [arrangement]);

  return (
    <>
      <TopBar>
        <ControlsRow>
          <PlayPauseButton />
          <StopButton />
          <LoopButton />
          <ZoomInButton />
          <ZoomOutButton />
          <MasterVolumeControl />
          <AutomaticScrollCheckbox />
          <SourceLoadError arrangement={arrangement} />
        </ControlsRow>
        <VisualizerWrapper>
          <FrequencyVisualizer analyserRef={analyserRef} isDarkMode={isDarkMode} />
        </VisualizerWrapper>
      </TopBar>

      <LoadingBadgeFrame>
        <WaveformViewOptions waveHeight={106} barWidth={2} barGap={0}>
          <WaveformRoot>
            <WaveformTimescale />
            <WaveformLoopRegion />
            {/* The panel of a track, written once: the pieces are bound to the
                track they are drawn for. The props are stable, so the panels do
                not render with this component. */}
            <WaveformTrackControls width={150}>
              <TrackRemoveButton onRemove={removeTrack} />
              <Controls>
                <Header style={{ justifyContent: 'center' }}>
                  <TrackName />
                </Header>
                <ButtonGroup>
                  <TrackMuteButton />
                  <TrackSoloButton />
                </ButtonGroup>
                <TrackVolumeSlider />
                <TrackEffectsButton effectsManager={trackEffectsManager} />
              </Controls>
            </WaveformTrackControls>
            <WaveformTracks />
            <WaveformSelection />
            <WaveformPlayhead />
          </WaveformRoot>
        </WaveformViewOptions>
        <LoadingBadge active={Boolean(isLoading)}>Loading: {loadedCount}/{totalCount}</LoadingBadge>
      </LoadingBadgeFrame>

      <TimeControlsBar>
        <ControlGroup>
          <TimeFormatSelect />
        </ControlGroup>

        <Separator />

        <ControlGroup>
          <SelectionTimeInputs />
        </ControlGroup>

        <Separator />

        <ControlGroup>
          <AudioPosition />
        </ControlGroup>

        <Separator />

        <ExportOptionsWrapper>
          <ExportSelect
            aria-label="What to export"
            value={exportMode}
            onChange={(e) => {
              setExportMode(e.target.value as 'master' | 'individual' | 'all');
              // A failure of the other mode's export is no longer about what is chosen
              setExportError(null);
            }}
          >
            <option value="master">Full Mix</option>
            <option value="individual">Individual Track</option>
            <option value="all">All Tracks (ZIP)</option>
          </ExportSelect>

          {exportMode === 'individual' && (
            <ExportSelect
              aria-label="Track to export"
              value={selectedTrack?.id ?? ''}
              onChange={(e) => {
                setChosenTrackId(e.target.value);
                // A failure of another track's export is not about this one
                setExportError(null);
              }}
            >
              {contextTracks.map((track, index) => (
                <option key={track.id} value={track.id}>
                  {track.name || `Track ${index + 1}`}
                </option>
              ))}
            </ExportSelect>
          )}

          <CheckboxLabel>
            <input
              type="checkbox"
              checked={applyEffectsToExport}
              onChange={(e) => setApplyEffectsToExport(e.target.checked)}
            />
            Apply Effects
          </CheckboxLabel>

          {exportMode === 'all' ? (
            <BaseControlButton
              ref={stopUnavailableClicks}
              onClick={handleExportAllAsZip}
              onKeyDown={ignoreHeldEnter}
              aria-disabled={isLoading || isExportingZip || contextTracks.length === 0 || undefined}
            >
              {isExportingZip ? `Exporting ${Math.round(zipProgress * 100)}%` : 'Export ZIP'}
            </BaseControlButton>
          ) : (
            <ExportWavButton
              label={exportMode === 'master' ? 'Export Mix' : 'Export Track'}
              filename={exportMode === 'master' ? 'mix' : 'track'}
              trackId={exportMode === 'individual' ? selectedTrack?.id : undefined}
              effectsFunction={offlineEffectsFunction}
              createOfflineTrackEffects={createOfflineTrackEffects}
              onExportStart={clearExportError}
              onExportError={showExportError}
            />
          )}
        </ExportOptionsWrapper>
        {/* Shown only: the provider announces a failed export. */}
        <ExportStatus data-export-status title={exportError ?? undefined}>
          {exportError}
        </ExportStatus>
      </TimeControlsBar>

      <StyledDropZone
        accept="audio/*"
        onFiles={handleFiles}
        fileFilter={(f) => f.type.startsWith('audio/')}
        label="Drop audio files or click to browse"
        dragLabel="Drop audio files here"
      >
        <DropZoneHint>
          Add your own music to try out the effects! Supports MP3, WAV, OGG, and more.
        </DropZoneHint>
      </StyledDropZone>
      <FailedDropsAlert drops={failedDrops} />
    </>
  );
};

export function EffectsExample() {
  const { theme, isDarkMode } = useDocusaurusTheme();
  const defaultsAddedRef = useRef(false);

  // The arrangement owns the tracks and loads their audio: each row is empty
  // until its audio has loaded (a placeholder is drawn only for a clip with a
  // `duration` or peaks)
  const arrangement = useCreateArrangement(() => audioConfigs.map((config) => audioTrack(config)));
  const sources = useArrangementSources(arrangement);
  const totalCount = sources.sources.size;
  const loadedCount = totalCount - sources.pendingCount - sources.failedCount;

  // Create dynamic effects manager for master effects
  const effectsManager = useDynamicEffects(256);
  const { analyserRef, masterEffects, addEffect: addMasterEffect, createOfflineEffectsFunction } = effectsManager;

  // Create track effects manager
  const trackEffectsManager = useTrackDynamicEffects();
  const { addEffectToTrack, clearTrackEffects, getTrackEffectsFunction } = trackEffectsManager;

  const createAdapter = useToneAdapter({
    effects: masterEffects,
    trackEffects: getTrackEffectsFunction,
    sampleRate: 48000,
  });

  // Add default effects once the declared files have settled (only once),
  // keyed by the ids of the tracks the arrangement holds then
  useEffect(() => {
    if (sources.isLoading || defaultsAddedRef.current) return;
    const tracks = arrangement.getTracks();
    if (tracks.length === 0) return;
    defaultsAddedRef.current = true;

    // Add a reverb to the master effects chain
    // The add functions return promises and reject if an effect cannot be built.
    const report = (err: unknown) => console.error('Could not add effect: ' + String(err));
    addMasterEffect('reverb').catch(report);

    // Add effects to individual tracks for demonstration
    // Kick: Compressor for punch
    if (tracks[0]) addEffectToTrack(tracks[0].id, 'compressor').catch(report);

    // Bass: Distortion for grit
    if (tracks[1]) addEffectToTrack(tracks[1].id, 'distortion').catch(report);

    // HiHat: Reverb for space
    if (tracks[2]) addEffectToTrack(tracks[2].id, 'reverb').catch(report);

    // Synth: Ping Pong Delay
    if (tracks[3]) addEffectToTrack(tracks[3].id, 'pingPongDelay').catch(report);
  }, [sources.isLoading, arrangement, addMasterEffect, addEffectToTrack]);

  // Handle delete track
  const handleDeleteTrack = useCallback((trackId: string) => {
    // Clear effects for this track. The removal is not an undo step: an undo
    // would bring the track back without the effects cleared here
    clearTrackEffects(trackId);
    arrangement.removeTrack(trackId, { undoable: false });
  }, [clearTrackEffects, arrangement]);

  return (
    <Container>
      <EffectRack effectsManager={effectsManager} />

      <WebAudioProvider
        arrangement={arrangement}
        createAdapter={createAdapter}
        sampleRate={48000}
        samplesPerPixel={512}
        zoomLevels={[256, 512, 1024, 2048, 4096]}
        theme={theme}
        automaticScroll={true}
      >
        <KeyboardShortcuts playback />
        <EffectsControls
          analyserRef={analyserRef}
          trackEffectsManager={trackEffectsManager}
          isDarkMode={isDarkMode}
          onDeleteTrack={handleDeleteTrack}
          createOfflineMasterEffects={createOfflineEffectsFunction}
          isLoading={sources.isLoading}
          loadedCount={loadedCount}
          totalCount={totalCount}
        />
      </WebAudioProvider>
    </Container>
  );
}
