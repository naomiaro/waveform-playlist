/**
 * MIDI Clip Splitting Example
 *
 * Three MIDI tracks from one .mid file, played with a SoundFont, with clip
 * headers so a split can be seen. Click inside a clip to select its track and
 * put the playhead there, then press S: the clip becomes two. Both halves keep
 * the clip's notes, and each plays and draws the part inside its own range.
 */

import { sitePath } from '../../utils/sitePath';
import React from 'react';
import styled from 'styled-components';
import {
  PlayPauseButton,
  StopButton,
  AudioPosition,
  KeyboardShortcuts,
  WaveformTimescale,
  WaveformTracks,
  WaveformClipHeaders,
  WaveformSelection,
  WaveformPlayhead,
  WaveformViewOptions,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  WaveformRoot,
  WaveformTrackControls,
  DefaultTrackControls,
  useCreateArrangement,
  useEditorControls,
  useUndoRedo,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { BaseControlButton } from '@waveform-playlist/ui-components';
import { useDocusaurusTheme } from '../../hooks/useDocusaurusTheme';
import { LoadingBadge, LoadingBadgeFrame } from './LoadingBadge';
import { useBaseMidi, useSoundFontCache } from './midiLoading';

// Three tracks: clean guitar, distortion guitar, bass
const MIDI_SRC = sitePath('/media/midi/RedHotChiliPeppers-ScarTissue.mid');
const SOUNDFONT_SRC = sitePath('/media/soundfont/A320U.sf2');

const Controls = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
  padding: 1rem;
  background: var(--ifm-background-surface-color, #f8f9fa);
  border: 1px solid var(--ifm-color-emphasis-300, #dee2e6);
  border-radius: 0.5rem;
  margin-bottom: 0.5rem;
`;

// Always mounted, with a fixed height: a message that appears must not move the editor
const StatusLine = styled.div`
  height: 1.5rem;
  line-height: 1.5rem;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  margin-bottom: 0.5rem;
  font-size: 0.875rem;
  color: var(--ifm-color-danger, #d08070);
`;

function UndoRedoButtons() {
  const { undo, redo } = useEditorControls();
  const { canUndo, canRedo } = useUndoRedo();
  return (
    <>
      <BaseControlButton onClick={undo} disabled={!canUndo}>
        Undo
      </BaseControlButton>
      <BaseControlButton onClick={redo} disabled={!canRedo}>
        Redo
      </BaseControlButton>
    </>
  );
}

export function MidiSplitExample() {
  const { theme } = useDocusaurusTheme();

  // Starts empty; the .mid file's tracks are added when it has loaded (not an undo step)
  const arrangement = useCreateArrangement();
  const midi = useBaseMidi(arrangement, MIDI_SRC);
  const soundFont = useSoundFontCache(SOUNDFONT_SRC);
  const createAdapter = useToneAdapter({ soundFontCache: soundFont.cache });

  const status =
    midi.status === 'failed'
      ? `The MIDI file could not be loaded: ${midi.message}`
      : soundFont.error
        ? `SoundFont failed to load (${soundFont.error}); the tracks play with Tone.js PolySynth instead.`
        : '';

  return (
    <WebAudioProvider
      arrangement={arrangement}
      createAdapter={createAdapter}
      samplesPerPixel={2048}
      mono
      theme={theme}
      automaticScroll
    >
      <KeyboardShortcuts playback clipSplitting undo />
      <Controls>
        <PlayPauseButton />
        <StopButton />
        <UndoRedoButtons />
        <AudioPosition />
      </Controls>
      <StatusLine role="status" title={status}>
        {status}
      </StatusLine>

      <LoadingBadgeFrame>
        <WaveformViewOptions waveHeight={90} progressBarWidth={2}>
          <WaveformRoot>
            <WaveformTimescale />
            <WaveformTrackControls>
              <DefaultTrackControls />
            </WaveformTrackControls>
            <WaveformTracks>
              <WaveformClipHeaders />
            </WaveformTracks>
            <WaveformSelection />
            <WaveformPlayhead />
          </WaveformRoot>
        </WaveformViewOptions>
        <LoadingBadge active={midi.status === 'loading' || soundFont.loading}>
          {midi.status === 'loading' ? 'Loading MIDI...' : 'Loading SoundFont...'}
        </LoadingBadge>
      </LoadingBadgeFrame>
    </WebAudioProvider>
  );
}
