import React, { FunctionComponent, useLayoutEffect, useMemo } from 'react';
import styled from 'styled-components';
import type { MidiNoteData, PixelAtBeat } from '@waveform-playlist/core';
import {
  MAX_CANVAS_WIDTH,
  FORCED_SYSTEM_COLORS,
  addBarToPath,
  placeNotes,
} from '@waveform-playlist/core';
import { useForcedColors } from '../hooks/useForcedColors';
import { useVisibleChunkIndices } from '../contexts/ScrollViewport';
import { useClipViewportOrigin } from '../contexts/ClipViewportOrigin';
import { useChunkedCanvasRefs } from '../hooks/useChunkedCanvasRefs';
import { canvasPixels, scaleToCanvas } from '../utils/canvasPixels';
import { useIdentityVersion } from '../hooks/useIdentityVersion';
import { defaultTheme } from '../wfpl-theme';

interface CanvasProps {
  readonly $cssWidth: number;
  readonly $waveHeight: number;
  readonly $left: number;
}

const NoteCanvas = styled.canvas.attrs<CanvasProps>((props) => ({
  style: {
    width: `${props.$cssWidth}px`,
    height: `${props.$waveHeight}px`,
    left: `${props.$left}px`,
  },
}))<CanvasProps>`
  position: absolute;
  top: 0;
  image-rendering: pixelated;
  image-rendering: crisp-edges;
`;

interface WrapperProps {
  readonly $index: number;
  readonly $cssWidth: number;
  readonly $waveHeight: number;
  readonly $backgroundColor: string;
}

const Wrapper = styled.div.attrs<WrapperProps>((props) => ({
  style: {
    top: `${props.$waveHeight * props.$index}px`,
    width: `${props.$cssWidth}px`,
    height: `${props.$waveHeight}px`,
  },
}))<WrapperProps>`
  position: absolute;
  background: ${(props) => props.$backgroundColor};
  transform: translateZ(0);
  backface-visibility: hidden;
`;

export interface PianoRollChannelProps {
  index: number;
  midiNotes: readonly MidiNoteData[];
  length: number;
  waveHeight: number;
  devicePixelRatio: number;
  /**
   * Where the beats of the clip are drawn: the pixel, from the clip's left
   * edge, of a beat counted from where its notes begin (core's `beatPixels`;
   * `ClipPeaks.pixelAtBeat` of a drawn clip). Pass the same function while
   * nothing moved: a new one draws the notes again.
   */
  pixelAtBeat: PixelAtBeat;
  noteColor?: string;
  isSelected?: boolean;
  transparentBackground?: boolean;
  backgroundColor?: string;
  /** The background on a selected track, instead of `backgroundColor`. */
  selectedBackgroundColor?: string;
}

export const PianoRollChannel: FunctionComponent<PianoRollChannelProps> = ({
  index,
  midiNotes,
  length,
  waveHeight,
  devicePixelRatio,
  pixelAtBeat,
  noteColor = defaultTheme.pianoRollNoteColor,
  isSelected = false,
  transparentBackground = false,
  backgroundColor = defaultTheme.pianoRollBackgroundColor,
  selectedBackgroundColor = defaultTheme.pianoRollSelectedBackgroundColor,
}) => {
  const { canvasRef, canvasMapRef } = useChunkedCanvasRefs();
  const clipOriginX = useClipViewportOrigin();
  const visibleChunkIndices = useVisibleChunkIndices(length, MAX_CANVAS_WIDTH, clipOriginX);

  // Compute note pitch range for vertical mapping
  const { minMidi, maxMidi } = useMemo(() => {
    if (midiNotes.length === 0) return { minMidi: 0, maxMidi: 127 };
    let min = 127,
      max = 0;
    for (const note of midiNotes) {
      if (note.midi < min) min = note.midi;
      if (note.midi > max) max = note.midi;
    }
    // Add 1-note padding on each side for visual breathing room
    return { minMidi: Math.max(0, min - 1), maxMidi: Math.min(127, max + 1) };
  }, [midiNotes]);

  // Forced colours (#1140): every note in the system text colour, solid. A
  // canvas keeps its own colours, and a note faded by velocity would fall
  // under 3:1 against the forced page colour, so velocity is not shown.
  const forcedColors = useForcedColors();
  const color = forcedColors ? FORCED_SYSTEM_COLORS.pianoRollNote : noteColor;

  // Fingerprint of everything the drawing depends on. Each canvas is stamped
  // with it after drawing, so when only the set of visible chunks changes
  // (scrolling) the chunks already on screen are skipped and only newly mounted
  // ones are drawn. Same scheme as Channel.
  const notesVersion = useIdentityVersion(midiNotes);
  const beatsVersion = useIdentityVersion(pixelAtBeat);
  const drawVersion = `${notesVersion}-${beatsVersion}-${waveHeight}-${devicePixelRatio}-${color}-${minMidi}-${maxMidi}-${length}-${forcedColors}`;

  // useLayoutEffect so canvas drawing completes before the browser paints —
  // prevents flicker from clearRect being visible for one frame.
  useLayoutEffect(() => {
    const noteRange = maxMidi - minMidi + 1;
    const noteHeight = Math.max(2, waveHeight / noteRange);
    let notesIn: ReturnType<typeof placeNotes> | undefined;

    for (const [canvasIdx, canvas] of canvasMapRef.current.entries()) {
      if (canvas.dataset.drawVersion === drawVersion) continue;
      const chunkPixelStart = canvasIdx * MAX_CANVAS_WIDTH;
      const canvasWidth = Math.min(length - chunkPixelStart, MAX_CANVAS_WIDTH);

      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.resetTransform();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = false;
      scaleToCanvas(ctx, canvas, canvasWidth, waveHeight);

      notesIn ??= placeNotes(midiNotes, { pixelAtBeat, clipWidth: length });
      for (const { note, x, width } of notesIn(chunkPixelStart, chunkPixelStart + canvasWidth)) {
        // MIDI note 127 is at top (y=0), note 0 at bottom
        const y = ((maxMidi - note.midi) / noteRange) * waveHeight;

        // Velocity maps to opacity: 0.3 (pp) → 1.0 (ff); solid in forced colours.
        const alpha = forcedColors ? 1 : 0.3 + note.velocity * 0.7;
        ctx.fillStyle = color;
        ctx.globalAlpha = alpha;

        // Rounded rectangle (1px radius); square corners where the canvas has
        // no roundRect.
        ctx.beginPath();
        addBarToPath(ctx, { x, y, width, height: noteHeight }, 1);
        ctx.fill();
      }

      ctx.globalAlpha = 1;
      canvas.dataset.drawVersion = drawVersion;
    }
  }, [
    canvasMapRef,
    midiNotes,
    waveHeight,
    devicePixelRatio,
    pixelAtBeat,
    color,
    forcedColors,
    minMidi,
    maxMidi,
    length,
    visibleChunkIndices,
    index,
    drawVersion,
  ]);

  const canvases = visibleChunkIndices.map((i) => {
    const chunkLeft = i * MAX_CANVAS_WIDTH;
    const currentWidth = Math.min(length - chunkLeft, MAX_CANVAS_WIDTH);

    return (
      <NoteCanvas
        key={`${length}-${i}`}
        $cssWidth={currentWidth}
        $left={chunkLeft}
        width={canvasPixels(currentWidth, devicePixelRatio)}
        height={canvasPixels(waveHeight, devicePixelRatio)}
        $waveHeight={waveHeight}
        data-index={i}
        ref={canvasRef}
      />
    );
  });

  const bgColor = transparentBackground
    ? 'transparent'
    : isSelected
      ? selectedBackgroundColor
      : backgroundColor;

  return (
    <Wrapper
      aria-hidden="true"
      data-piano-roll=""
      $index={index}
      $cssWidth={length}
      $waveHeight={waveHeight}
      $backgroundColor={bgColor}
    >
      {canvases}
    </Wrapper>
  );
};
