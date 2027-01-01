import { sitePath } from '../../utils/sitePath';
import React, { useMemo, useState } from 'react';
import styled from 'styled-components';
import { DragDropProvider } from '@dnd-kit/react';
import { Accessibility } from '@dnd-kit/dom';
import type { Plugins } from '@dnd-kit/abstract';
import { RestrictToHorizontalAxis } from '@dnd-kit/abstract/modifiers';
import { createTrack, type ArrangementTrack, type ClipId, type LoadingClip } from '@waveform-playlist/core';
import {
  ClipCollisionModifier,
  ClipInteractionOptions,
  PlayPauseButton,
  StopButton,
  AudioPosition,
  useDragSensors,
  useTimelineAxis,
  WaveformClipHeaders,
  WaveformFades,
  WaveformPlayhead,
  WaveformSelection,
  WaveformTimescale,
  WaveformTracks,
  WaveformViewOptions,
} from '@dawcore/react';
import {
  WebAudioProvider,
  ClipControls,
  DefaultTrackControls,
  TrackReorderGrip,
  WaveformRoot,
  WaveformTrackControls,
  useClipDragHandlers,
  useEditorControls,
  useArrangement,
  useCreateArrangement,
} from '@dawcore/react/web-audio';
import { useToneAdapter } from '@dawcore/react/tone-adapter';
import { useDocusaurusTheme } from '../../hooks/useDocusaurusTheme';
import { SourceLoadError } from './SourceLoadError';

const Controls = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  margin-bottom: 20px;
  align-items: center;
`;

const Option = styled.label`
  display: inline-flex;
  gap: 6px;
  align-items: center;
  font-size: 0.875rem;
  cursor: pointer;
`;

const AUDIO = sitePath('/media/audio/AlbertKader_Ubiquitous/');

const audioFiles = [
  { id: 'kick', src: AUDIO + '01_Kick.opus' },
  { id: 'claps', src: AUDIO + '04_Claps.opus' },
  { id: 'bass', src: AUDIO + '08_Bass.opus' },
];

const trackConfigs = [
  {
    name: 'Kick',
    clips: [
      { fileId: 'kick', startTime: 0, duration: 6, offset: 0 },
      { fileId: 'kick', startTime: 10, duration: 6, offset: 6 },
    ],
  },
  {
    name: 'Claps',
    clips: [
      { fileId: 'claps', startTime: 4, duration: 4, offset: 0 },
      { fileId: 'claps', startTime: 12, duration: 4, offset: 4 },
    ],
  },
  {
    name: 'Bass',
    clips: [{ fileId: 'bass', startTime: 2, duration: 12, offset: 0 }],
  },
];

const fileSrc = (fileId: string): string => {
  const file = audioFiles.find((f) => f.id === fileId);
  if (!file) throw new Error(`Audio file not found for ID: ${fileId}`);
  return file.src;
};

// Each clip is a loading clip in seconds that names its file: the arrangement
// fetches each file once, the waveform draws a placeholder until it has
// decoded, and the page is ready when every file has.
const buildTracks = (): ArrangementTrack[] =>
  trackConfigs.map((config) => ({
    ...createTrack({ name: config.name, clips: [] }),
    clips: config.clips.map(
      (clip, index): LoadingClip => ({
        id: `${clip.fileId}-${index}`,
        src: fileSrc(clip.fileId),
        start: clip.startTime,
        duration: clip.duration,
        offset: clip.offset,
        name: `${config.name} ${clip.offset}-${clip.offset + clip.duration}s`,
      })
    ),
  }));

// dnd-kit's default plugins without its Accessibility plugin, as
// ClipInteractionProvider has them: nothing here drags with the keyboard, and
// the plugin would tell a screen reader how to on every clip header.
const withoutAccessibility = (defaults: Plugins): Plugins =>
  defaults.filter((plugin) => plugin !== Accessibility);

interface ClipDragSetupProps {
  touchOptimized: boolean;
  children: React.ReactNode;
}

/**
 * The part an app writes when it does not use `ClipInteractionProvider`: its
 * own `DragDropProvider`, with the library's sensors, drag handlers and
 * collision modifier. The tracks need nothing here: a reorder grip carries out
 * its own drag.
 */
function ClipDragSetup({ touchOptimized, children }: ClipDragSetupProps) {
  // Where the clips are drawn, at the zoom of the provider
  const axis = useTimelineAxis();
  // What a move collides with: the arrangement's tracks, clips still loading
  // included, as for the moveClip of the drop (#859)
  const arrangement = useArrangement();
  const { setSelectedClipId } = useEditorControls();

  // With touchOptimized, a touch has to hold for 250ms before a drag starts,
  // so a swipe still scrolls. Mouse and pen are unaffected.
  const sensors = useDragSensors({ touchOptimized });

  const {
    onDragStart: handleDragStart,
    onDragMove,
    onDragEnd,
  } = useClipDragHandlers();

  // Select the clip that is being dragged, and its track with it: a finger's
  // drag sends no press that would.
  const onDragStart: typeof handleDragStart = (event) => {
    const clipId = event.operation?.source?.data?.clipId as ClipId | undefined;
    if (clipId) setSelectedClipId(clipId);
    handleDragStart(event);
  };

  // The collision modifier reads the tracks and the tempo of the arrangement at
  // each move, so the modifiers array is not rebuilt when they change.
  const modifiers = useMemo(
    () => [
      RestrictToHorizontalAxis,
      ClipCollisionModifier.configure({ arrangement, axis }),
    ],
    [arrangement, axis]
  );

  return (
    <DragDropProvider
      sensors={sensors}
      plugins={withoutAccessibility}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
      modifiers={modifiers}
    >
      {children}
    </DragDropProvider>
  );
}

export function CustomDragSetupExample() {
  const { theme } = useDocusaurusTheme();
  // The arrangement owns the tracks and loads their audio
  const arrangement = useCreateArrangement(buildTracks);
  const createAdapter = useToneAdapter({ sampleRate: 48000 });
  const [interactive, setInteractive] = useState(true);
  const [touchOptimized, setTouchOptimized] = useState(false);

  return (
    <WebAudioProvider
      arrangement={arrangement}
      createAdapter={createAdapter}
      sampleRate={48000}
      samplesPerPixel={1024}
      mono
      theme={theme}
    >
      <Controls>
        <PlayPauseButton />
        <StopButton />
        <AudioPosition />
        <SourceLoadError arrangement={arrangement} />
        <Option>
          <input
            type="checkbox"
            checked={interactive}
            onChange={(e) => setInteractive(e.target.checked)}
          />
          Clips can be dragged and trimmed
        </Option>
        <Option>
          <input
            type="checkbox"
            checked={touchOptimized}
            onChange={(e) => setTouchOptimized(e.target.checked)}
          />
          Touch-optimized (hold to drag, wide trim handles)
        </Option>
      </Controls>

      <ClipDragSetup touchOptimized={touchOptimized}>
        {/* The one place the clips learn what they may do. No part takes a prop for it. */}
        <ClipInteractionOptions enabled={interactive} touchOptimized={touchOptimized}>
          <WaveformViewOptions waveHeight={100} barWidth={4} barGap={0}>
            {/* WaveformEditor's parts, with a reorder grip beside each track's panel. */}
            <WaveformRoot>
              <WaveformTimescale />
              <WaveformTrackControls>
                <DefaultTrackControls />
                <TrackReorderGrip />
              </WaveformTrackControls>
              <WaveformTracks>
                <WaveformClipHeaders />
                <WaveformFades />
              </WaveformTracks>
              <WaveformSelection />
              <WaveformPlayhead />
            </WaveformRoot>
            {interactive && <ClipControls />}
          </WaveformViewOptions>
        </ClipInteractionOptions>
      </ClipDragSetup>
    </WebAudioProvider>
  );
}
