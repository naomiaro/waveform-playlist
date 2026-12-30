import React from 'react';
import { ignoreHeldEnter, type ExportChannels, type TrackId } from '@waveform-playlist/core';
import { BaseControlButton, stopUnavailableClicks } from '@waveform-playlist/ui-components';
import { useTimeline, useMixer } from '../contexts/providerContexts';
import {
  useExportWav,
  type ExportResult,
  type OfflineEffectsFunction,
  type OfflineTrackEffectsFunction,
} from '../hooks/useExportWav';

export interface ExportWavButtonProps {
  /** Button label. Default: 'Export WAV' */
  label?: string;
  /** Button label while an export is running. Default: 'Exporting WAV…' */
  exportingLabel?: string;
  /**
   * Filename for the downloaded file (without extension). A single track's file
   * is named `<filename>_<track name>`.
   */
  filename?: string;
  /**
   * The id of the one track to export. Left out, the mix of the audible tracks
   * is exported. Given, that track alone, as it sounds on its own: its mute
   * and the other tracks' solo are ignored, and the master chain
   * (`effectsFunction`) applies too.
   */
  trackId?: TrackId;
  /**
   * Channels of the file: 2, or 1 for the mix of both sides,
   * (left + right) / 2. Any other value fails the export (`onExportError`).
   * @default 2
   */
  channels?: ExportChannels;
  /**
   * Length of the file in seconds, exactly, for example the mix's for one
   * track. A value that is not a finite number above 0 fails the export
   * (`onExportError`).
   * @default to the end of the content, and with effects on until their tail
   * is quiet, at most 60 s
   */
  duration?: number;
  /** Bit depth: 16 or 32 */
  bitDepth?: 16 | 32;
  /**
   * Optional effects function for master effects. When provided, export renders
   * through the effects chain (WAM entries included). May be async. Clip fades
   * are always rendered.
   */
  effectsFunction?: OfflineEffectsFunction;
  /**
   * Optional function to create offline track effects.
   * Takes a trackId and returns an offline effects function for that track.
   */
  createOfflineTrackEffects?: (trackId: TrackId) => OfflineTrackEffectsFunction | undefined;
  /** CSS class name */
  className?: string;
  /**
   * Callback when an export starts, before it renders: a page can clear the
   * outcome of the previous export here. A throw from it is the app's own
   * error, an unhandled rejection, and no export starts.
   */
  onExportStart?: () => void;
  /** Callback when export completes */
  onExportComplete?: (blob: Blob) => void;
  /**
   * Callback when export fails. Without it, the failure is written to the
   * console with `console.error`. A throw from `onExportComplete` is not a
   * failed export: it is the app's own error, an unhandled rejection.
   */
  onExportError?: (error: Error) => void;
}

export const ExportWavButton: React.FC<ExportWavButtonProps> = ({
  label = 'Export WAV',
  exportingLabel = 'Exporting WAV…',
  filename = 'export',
  trackId,
  channels,
  duration,
  bitDepth = 16,
  effectsFunction,
  createOfflineTrackEffects,
  className,
  onExportStart,
  onExportComplete,
  onExportError,
}) => {
  const { tracks } = useTimeline();
  const { trackStates } = useMixer();
  const { exportWav, isExporting } = useExportWav();

  const handleExport = async () => {
    // Outside the try, as onExportComplete: a throw from it is not a failed export.
    onExportStart?.();
    let result: ExportResult;
    try {
      result = await exportWav(tracks, trackStates, {
        filename,
        trackId,
        channels,
        duration,
        bitDepth,
        effectsFunction,
        createOfflineTrackEffects,
        autoDownload: true,
      });
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error));
      if (onExportError) {
        onExportError(failure);
      } else {
        // The error itself as the second argument: its stack and `cause` stay.
        console.error(
          '[waveform-playlist] The WAV export failed. ' +
            'Pass `onExportError` to ExportWavButton to show this in your app.',
          failure
        );
      }
      return;
    }
    // Outside the try: a throw from the app's own callback is not a failed export.
    onExportComplete?.(result.blob);
  };

  const buttonLabel = isExporting ? exportingLabel : label;

  return (
    // Unavailable while exporting or with no tracks: `aria-disabled`, so it
    // keeps focus; a press is ignored and its click stops here (#726). A held
    // Enter exports once: a quick export is over before the next repeat.
    <BaseControlButton
      ref={stopUnavailableClicks}
      onClick={handleExport}
      onKeyDown={ignoreHeldEnter}
      aria-disabled={isExporting || tracks.length === 0 || undefined}
      className={className}
    >
      {buttonLabel}
    </BaseControlButton>
  );
};
