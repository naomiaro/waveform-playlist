import React, { FunctionComponent, useEffect } from 'react';
import { useDevicePixelRatio, useWaveformViewInfo, useTheme } from '../contexts';
import { Channel } from './Channel';
import { PianoRollChannel } from './PianoRollChannel';
import { SpectrogramChannel } from './SpectrogramChannel';
import type {
  ClipSegment,
  RenderMode,
  MidiNoteData,
  PixelAtBeat,
  SpectrogramCanvasRegistration,
  ClipId,
} from '@waveform-playlist/core';

export interface SmartChannelProps {
  className?: string;
  index: number;
  data: Int8Array | Int16Array;
  bits: 8 | 16;
  length: number;
  isSelected?: boolean; // Whether this channel's track is selected
  /** If true, background is transparent (for use with external progress overlay) */
  transparentBackground?: boolean;
  /** Linear gain applied to the drawn waveform bars (see `ChannelProps.gain`).
   *  Waveform rendering only — spectrogram and piano roll ignore it. */
  gain?: number;
  /** Draws the waveform as a line through its samples (see
   *  `ChannelProps.lineSamplesPerPixel`): `PeakData`'s field of that name. */
  lineSamplesPerPixel?: number;
  /** The stretches of a clip whose pixels are of different lengths (see
   *  `ChannelProps.segments`): `PeakData`'s field of that name. */
  segments?: readonly ClipSegment[];
  /** Render mode: waveform, spectrogram, or both */
  renderMode?: RenderMode;
  /** Clip ID for spectrogram canvas registration */
  spectrogramClipId?: ClipId;
  /** Single-call registration for spectrogram canvases (from SpectrogramIntegration). */
  spectrogramOnCanvasRegister?: (reg: SpectrogramCanvasRegistration) => void;
  /** Counterpart for chunk unmount / unmount. */
  spectrogramOnCanvasUnregister?: (canvasId: string) => void;
  /**
   * The range of the audio the spectrogram is drawn for, in samples of the
   * clip's own audio buffer (its rate, not the view's): where
   * the drawn clip starts in its audio and how much it covers. Its canvases
   * register with it (see `SpectrogramChannel`). Omitted: the clip's own.
   */
  spectrogramOffsetSamples?: number;
  spectrogramDurationSamples?: number;
  /** The clip's stretches for its spectrogram (`SpectrogramChannel`'s `segments`). */
  spectrogramSegments?: readonly ClipSegment[];
  /** The view's number for spectrogram canvas ids (`SpectrogramChannel`'s `getViewNumber`). */
  spectrogramGetViewNumber?: () => number | undefined;
  /** The view's scrolling element (`SpectrogramChannel`'s `getScrollContainer`). */
  spectrogramGetScrollContainer?: () => HTMLElement | null;
  /**
   * The notes of a MIDI clip. When given (an empty array included), the
   * channel is drawn as a piano roll and `renderMode` is not used. Pass the
   * same array while the notes are unchanged: a new array is redrawn.
   */
  midiNotes?: readonly MidiNoteData[];
  /**
   * Where the beats of a MIDI clip are drawn (`ClipPeaks.pixelAtBeat`; see
   * `PianoRollChannelProps`). Without it the notes are not drawn, and a
   * development build warns.
   */
  pixelAtBeat?: PixelAtBeat;
}

/** A MIDI clip whose place is not given: an empty piano roll. */
const NO_NOTES: readonly MidiNoteData[] = [];
const AT_THE_EDGE: PixelAtBeat = () => 0;

export const SmartChannel: FunctionComponent<SmartChannelProps> = ({
  isSelected,
  transparentBackground,
  renderMode = 'waveform',
  spectrogramClipId,
  spectrogramOnCanvasRegister,
  spectrogramOnCanvasUnregister,
  spectrogramOffsetSamples,
  spectrogramDurationSamples,
  spectrogramSegments,
  spectrogramGetViewNumber,
  spectrogramGetScrollContainer,
  midiNotes,
  pixelAtBeat,
  ...props
}) => {
  const theme = useTheme();
  const { waveHeight, barWidth, barGap, roundedBars } = useWaveformViewInfo();
  const devicePixelRatio = useDevicePixelRatio();

  const isUnplaced = !pixelAtBeat && (midiNotes?.length ?? 0) > 0;
  useEffect(() => {
    if (!isUnplaced) return;
    try {
      if (process.env.NODE_ENV !== 'production') {
        console.warn(
          '[waveform-playlist] SmartChannel: midiNotes are drawn only with pixelAtBeat (that of the ClipPeaks, or beatPixels of core)'
        );
      }
    } catch {
      /* no process: production */
    }
  }, [isUnplaced]);

  // Use selected colors if track is selected
  const waveOutlineColor =
    isSelected && theme ? theme.selectedWaveOutlineColor : theme?.waveOutlineColor;

  const waveFillColor = isSelected && theme ? theme.selectedWaveFillColor : theme?.waveFillColor;

  // Get draw mode from theme (defaults to 'inverted' for backwards compatibility)
  const drawMode = theme?.waveformDrawMode || 'inverted';

  // A clip with notes is a MIDI clip (core's clipKind rule: not null, an empty
  // array included). It is a piano roll whatever the render mode, so this
  // comes before the spectrogram branches.
  if (midiNotes != null) {
    return (
      <PianoRollChannel
        index={props.index}
        midiNotes={pixelAtBeat ? midiNotes : NO_NOTES}
        length={props.length}
        waveHeight={waveHeight}
        devicePixelRatio={devicePixelRatio}
        pixelAtBeat={pixelAtBeat ?? AT_THE_EDGE}
        noteColor={theme?.pianoRollNoteColor}
        isSelected={isSelected}
        transparentBackground={transparentBackground}
        backgroundColor={theme?.pianoRollBackgroundColor}
        selectedBackgroundColor={theme?.pianoRollSelectedBackgroundColor}
      />
    );
  }

  // Spectrogram requires registration callbacks and a clip ID.
  const hasSpectrogram =
    spectrogramClipId && spectrogramOnCanvasRegister && spectrogramOnCanvasUnregister;

  if (renderMode === 'spectrogram' && hasSpectrogram) {
    return (
      <SpectrogramChannel
        index={props.index}
        length={props.length}
        waveHeight={waveHeight}
        devicePixelRatio={devicePixelRatio}
        clipId={spectrogramClipId}
        onCanvasRegister={spectrogramOnCanvasRegister}
        onCanvasUnregister={spectrogramOnCanvasUnregister}
        offsetSamples={spectrogramOffsetSamples}
        durationSamples={spectrogramDurationSamples}
        segments={spectrogramSegments}
        getViewNumber={spectrogramGetViewNumber}
        getScrollContainer={spectrogramGetScrollContainer}
      />
    );
  }

  if (renderMode === 'both' && hasSpectrogram) {
    // Spectrogram above, waveform below — each at half waveHeight so the
    // overall track container stays the same height as a single-mode track.
    const halfHeight = Math.floor(waveHeight / 2);
    return (
      <>
        <SpectrogramChannel
          index={props.index * 2}
          channelIndex={props.index}
          length={props.length}
          waveHeight={halfHeight}
          devicePixelRatio={devicePixelRatio}
          clipId={spectrogramClipId}
          onCanvasRegister={spectrogramOnCanvasRegister}
          onCanvasUnregister={spectrogramOnCanvasUnregister}
          offsetSamples={spectrogramOffsetSamples}
          durationSamples={spectrogramDurationSamples}
          segments={spectrogramSegments}
          getViewNumber={spectrogramGetViewNumber}
          getScrollContainer={spectrogramGetScrollContainer}
        />
        <div
          style={{
            position: 'absolute',
            top: (props.index * 2 + 1) * halfHeight,
            width: props.length,
            height: halfHeight,
          }}
        >
          <Channel
            {...props}
            index={0}
            waveOutlineColor={waveOutlineColor}
            waveFillColor={waveFillColor}
            waveHeight={halfHeight}
            devicePixelRatio={devicePixelRatio}
            barWidth={barWidth}
            barGap={barGap}
            roundedBars={roundedBars}
            transparentBackground={transparentBackground}
            drawMode={drawMode}
          />
        </div>
      </>
    );
  }

  // Default: waveform mode
  return (
    <Channel
      {...props}
      waveOutlineColor={waveOutlineColor}
      waveFillColor={waveFillColor}
      waveHeight={waveHeight}
      devicePixelRatio={devicePixelRatio}
      barWidth={barWidth}
      barGap={barGap}
      roundedBars={roundedBars}
      transparentBackground={transparentBackground}
      drawMode={drawMode}
    />
  );
};
