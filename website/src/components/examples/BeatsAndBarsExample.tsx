import { sitePath } from '../../utils/sitePath';
import React, { useState } from 'react';
import styled from 'styled-components';
import { createTrack, type ArrangementTrack, type LoadingClip, type MusicalTime, type SnapTo } from '@waveform-playlist/core';
import {
  KeyboardShortcuts,
  PlayPauseButton,
  StopButton,
  AudioPosition,
  AutomaticScrollCheckbox,
  WaveformTimescale,
  WaveformTracks,
  WaveformClipHeaders,
  WaveformFades,
  WaveformGrid,
  WaveformSelection,
  WaveformPlayhead,
  WaveformViewOptions,
  useIsPlaying,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  ClipInteractionProvider,
  LoopButton,
  ZoomInButton,
  ZoomOutButton,
  MasterVolumeControl,
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
  useCreateArrangement,
  useArrangementSources,
  useMusicalTime,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import type { Arrangement } from '@waveform-playlist/engine';
import {
  BeatsAndBarsProvider,
  BaseSelectSmall,
  BaseInputSmall,
  InlineLabel,
  type ScaleMode,
} from '@waveform-playlist/ui-components';
import { useDocusaurusTheme } from '../../hooks/useDocusaurusTheme';
import { SourceLoadError } from './SourceLoadError';
import { LoadingBadge, LoadingBadgeFrame } from './LoadingBadge';

const Controls = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 20px;
  align-items: center;
`;

const ControlGroup = styled.div`
  display: flex;
  gap: 5px;
  align-items: center;
  padding-right: 15px;
  border-right: 1px solid var(--ifm-color-emphasis-300, #ddd);

  &:last-child {
    border-right: none;
  }
`;

// Audio files - each file is loaded and decoded once by the arrangement,
// however many clips name it
// All from Ubiquitous for consistency
const audioFiles = [
  { id: 'kick', src: sitePath('/media/audio/AlbertKader_Ubiquitous/01_Kick.opus') },
  { id: 'hihat', src: sitePath('/media/audio/AlbertKader_Ubiquitous/02_HiHat1.opus') },
  { id: 'claps', src: sitePath('/media/audio/AlbertKader_Ubiquitous/04_Claps.opus') },
  { id: 'shakers', src: sitePath('/media/audio/AlbertKader_Ubiquitous/07_Shakers.opus') },
  { id: 'bass', src: sitePath('/media/audio/AlbertKader_Ubiquitous/08_Bass.opus') },
  {
    id: 'synth1',
    src: sitePath('/media/audio/AlbertKader_Ubiquitous/09_Synth1_Unmodulated.opus'),
  },
  { id: 'synth2', src: sitePath('/media/audio/AlbertKader_Ubiquitous/11_Synth2.opus') },
];

// Track configuration with multiple clips demonstrating gaps and positioning
const trackConfigs = [
  {
    name: 'Kick',
    clips: [
      { fileId: 'kick', startTime: 0, duration: 8, offset: 0 },
      { fileId: 'kick', startTime: 12, duration: 8, offset: 8 },
    ],
  },
  {
    name: 'HiHat',
    clips: [{ fileId: 'hihat', startTime: 4, duration: 12, offset: 4 }],
  },
  {
    name: 'Claps',
    clips: [
      { fileId: 'claps', startTime: 8, duration: 4, offset: 0 },
      { fileId: 'claps', startTime: 16, duration: 4, offset: 4 },
    ],
  },
  {
    name: 'Shakers',
    clips: [
      { fileId: 'shakers', startTime: 0, duration: 6, offset: 0 },
      { fileId: 'shakers', startTime: 10, duration: 6, offset: 6 },
    ],
  },
  {
    name: 'Bass',
    // The whole file: it decodes to 16.645 s (48 kHz), so the clip ends with it.
    clips: [{ fileId: 'bass', startTime: 0, duration: 16.64, offset: 0 }],
  },
  {
    name: 'Synth 1',
    clips: [
      { fileId: 'synth1', startTime: 4, duration: 8, offset: 2 },
      { fileId: 'synth1', startTime: 14, duration: 6, offset: 10 },
    ],
  },
  {
    name: 'Synth 2',
    clips: [
      { fileId: 'synth2', startTime: 0, duration: 4, offset: 0 },
      { fileId: 'synth2', startTime: 8, duration: 4, offset: 4 },
      { fileId: 'synth2', startTime: 16, duration: 4, offset: 8 },
    ],
  },
];

const fileSrc = (fileId: string): string => {
  const file = audioFiles.find((f) => f.id === fileId);
  if (!file) throw new Error(`Audio file not found for ID: ${fileId}`);
  return file.src;
};

// Build tracks from config. Each clip is a loading clip in seconds; its
// duration lets the waveform draw it as a placeholder at once, and the
// arrangement makes it a playable clip when its file has decoded.
const buildTracks = (): ArrangementTrack[] =>
  trackConfigs.map((trackConfig) => {
    const clips: LoadingClip[] = trackConfig.clips.map((clipConfig, index) => ({
      id: `${clipConfig.fileId}-${index}`,
      src: fileSrc(clipConfig.fileId),
      start: clipConfig.startTime,
      duration: clipConfig.duration,
      offset: clipConfig.offset,
      name: `${trackConfig.name} ${clipConfig.offset}-${clipConfig.offset + clipConfig.duration}s`,
    }));

    return {
      ...createTrack({
        name: trackConfig.name,
        clips: [],
        muted: false,
        soloed: false,
        volume: 1,
        pan: 0,
      }),
      clips,
    };
  });

/** Every snap value, in the dropdown's groups: core's `SnapTo`. */
const MUSICAL_SNAPS: ReadonlyArray<[SnapTo, string]> = [
  ['bar', 'Bar'],
  ['beat', 'Beat'],
  ['1/2', '1/2'],
  ['1/4', '1/4'],
  ['1/8', '1/8'],
  ['1/16', '1/16'],
  ['1/32', '1/32'],
  ['1/64', '1/64'],
  ['1/128', '1/128'],
  ['1/2T', '1/2T'],
  ['1/4T', '1/4T'],
  ['1/8T', '1/8T'],
  ['1/16T', '1/16T'],
  ['1/32T', '1/32T'],
  ['1/64T', '1/64T'],
];
const TIME_SNAPS: ReadonlyArray<[SnapTo, string]> = [
  ['second', 'Second'],
  ['decisecond', 'Decisecond'],
  ['centisecond', 'Centisecond'],
  ['millisecond', 'Millisecond'],
  ['sample', 'Sample'],
];

/** The song: one tempo and one time signature, and half the tempo from bar 5 on when asked. */
function songOf(bpm: number, [numerator, denominator]: [number, number], slowsDown: boolean): MusicalTime {
  // Beats are quarter notes: a bar of 6/8 is three of them.
  const fifthBar = (4 * numerator * 4) / denominator;
  return {
    tempos: [{ beat: 0, bpm }, ...(slowsDown ? [{ beat: fifthBar, bpm: bpm / 2 }] : [])],
    meters: [{ beat: 0, numerator, denominator }],
  };
}

const FIRST_SONG = songOf(126, [4, 4], false);

/** The tempo and the time signature are the arrangement's: read from it, and changed there. */
function SongControls({ arrangement }: { arrangement: Arrangement }) {
  const { tempos, meters } = useMusicalTime(arrangement);
  // A tempo changes only while nothing plays or waits to.
  const { isPlaying, isStarting } = useIsPlaying();
  const isLocked = isPlaying || isStarting;
  const bpm = tempos[0].bpm;
  const slowsDown = tempos.length > 1;
  const signature: [number, number] = [meters[0].numerator, meters[0].denominator];
  const [bpmText, setBpmText] = useState(String(bpm));

  return (
    <>
      <ControlGroup>
        <InlineLabel>
          BPM{' '}
          <BaseInputSmall
            type="number"
            min={20}
            max={300}
            value={bpmText}
            disabled={isLocked}
            onChange={(e) => {
              setBpmText(e.target.value);
              const next = Number(e.target.value);
              if (next >= 20 && next <= 300) arrangement.setMusicalTime(songOf(next, signature, slowsDown));
            }}
            onBlur={() => setBpmText(String(bpm))}
            style={{ width: 60 }}
          />
        </InlineLabel>
      </ControlGroup>
      <ControlGroup>
        <InlineLabel>
          <input
            type="checkbox"
            checked={slowsDown}
            disabled={isLocked}
            onChange={(e) => arrangement.setMusicalTime(songOf(bpm, signature, e.target.checked))}
          />{' '}
          Half tempo from bar 5
        </InlineLabel>
      </ControlGroup>
      <ControlGroup>
        <InlineLabel>
          Time Sig{' '}
          <BaseSelectSmall
            value={signature.join('/')}
            disabled={isLocked}
            onChange={(e) => {
              const [num, den] = e.target.value.split('/').map(Number);
              arrangement.setMusicalTime(songOf(bpm, [num, den], slowsDown));
            }}
          >
            <option value="4/4">4/4</option>
            <option value="3/4">3/4</option>
            <option value="6/8">6/8</option>
            <option value="2/2">2/2</option>
            <option value="5/4">5/4</option>
            <option value="7/8">7/8</option>
          </BaseSelectSmall>
        </InlineLabel>
      </ControlGroup>
    </>
  );
}

export function BeatsAndBarsExample() {
  const { theme } = useDocusaurusTheme();

  const [scaleMode, setScaleMode] = useState<ScaleMode>('beats');
  // One snap value decides whether clips snap and to what, in either scale.
  const [snap, setSnap] = useState<SnapTo>('smart');
  // The grid follows the scale: bars and beats, or seconds.
  const [showGrid, setShowGrid] = useState(true);

  // The arrangement owns the tracks, loads their audio and holds the tempos
  const arrangement = useCreateArrangement(buildTracks, { musicalTime: FIRST_SONG });
  const createAdapter = useToneAdapter({ sampleRate: 48000 });
  const sources = useArrangementSources(arrangement);
  const settledCount = sources.sources.size - sources.pendingCount;

  return (
    <WebAudioProvider
      arrangement={arrangement}
      createAdapter={createAdapter}
      sampleRate={48000}
      samplesPerPixel={1024}
      mono
      automaticScroll
      theme={theme}
    >
      <BeatsAndBarsProvider scaleMode={scaleMode}>
        <ClipInteractionProvider snap={snap}>
          <KeyboardShortcuts playback clipSplitting undo />
          <Controls>
            <ControlGroup>
              <PlayPauseButton />
              <StopButton />
              <LoopButton />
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
              <AutomaticScrollCheckbox />
            </ControlGroup>
            <ControlGroup>
              <MasterVolumeControl />
            </ControlGroup>
          </Controls>
          <Controls>
            <ControlGroup>
              <InlineLabel>
                Scale{' '}
                <BaseSelectSmall
                  value={scaleMode}
                  onChange={(e) => setScaleMode(e.target.value as ScaleMode)}
                >
                  <option value="beats">Beats &amp; Bars</option>
                  <option value="temporal">Temporal</option>
                </BaseSelectSmall>
              </InlineLabel>
            </ControlGroup>
            <SongControls arrangement={arrangement} />
            <ControlGroup>
              <InlineLabel>
                Snap{' '}
                <BaseSelectSmall value={snap} onChange={(e) => setSnap(e.target.value as SnapTo)}>
                  <option value="off">Off</option>
                  <option value="smart">Smart</option>
                  <optgroup label="Musical">
                    {MUSICAL_SNAPS.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Time">
                    {TIME_SNAPS.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </optgroup>
                </BaseSelectSmall>
              </InlineLabel>
            </ControlGroup>
            <ControlGroup>
              <InlineLabel>
                <input
                  type="checkbox"
                  checked={showGrid}
                  onChange={(e) => setShowGrid(e.target.checked)}
                />{' '}
                Grid
              </InlineLabel>
            </ControlGroup>
          </Controls>

          <LoadingBadgeFrame>
            <WaveformViewOptions waveHeight={100} barWidth={4} barGap={0}>
              {/* WaveformEditor's parts, with the grid under the rows. */}
              <WaveformRoot>
                <WaveformTimescale />
                <WaveformLoopRegion />
                <WaveformTrackControls />
                <WaveformTracks>
                  <WaveformClipHeaders />
                  <WaveformFades />
                  {showGrid && <WaveformGrid />}
                </WaveformTracks>
                <WaveformSelection />
                <WaveformPlayhead />
              </WaveformRoot>
            </WaveformViewOptions>
            <LoadingBadge active={sources.isLoading}>Loading: {settledCount}/{sources.sources.size}</LoadingBadge>
          </LoadingBadgeFrame>
        </ClipInteractionProvider>
      </BeatsAndBarsProvider>
    </WebAudioProvider>
  );
}
