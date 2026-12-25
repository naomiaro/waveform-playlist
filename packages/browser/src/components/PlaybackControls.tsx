import React, { useCallback } from 'react';
import { ignoreHeldEnter } from '@waveform-playlist/core';
import { BaseControlButton, stopUnavailableClicks } from '@waveform-playlist/ui-components';
import {
  useSelection,
  usePlaybackControls,
  useEditorControls,
  useTimeline,
  usePlaybackRefs,
  useAudioEnd,
  useLoop,
  useIsPlaying,
  usePlaybackPhaseContext,
  useTakeTrackIds,
} from '../contexts/providerContexts';
import { usePlayFromSelectionOrCursor } from '../hooks/usePlayFromSelectionOrCursor';

// Play/Pause, Stop, Rewind, Fast Forward and the two skips read only what
// both providers have (#688), so they work under WebAudioProvider and
// under MediaElementProvider. The loop buttons below are
// WebAudioProvider only.
//
// A button that is unavailable for now carries `aria-disabled="true"`, not
// `disabled` (#726): it keeps focus, ignores a press, and its click stops at
// the button (`stopUnavailableClicks`), as a disabled button's does. Space and
// Enter on it go to the shortcuts (core's focused-control rule).

export interface PlayPauseButtonProps {
  /** The label while stopped or paused, when a press plays. Default: `'Play'` */
  playLabel?: string;
  /** The label while playing or starting, when a press pauses. Default: `'Pause'` */
  pauseLabel?: string;
  /** The label while a take runs, when a press ends and saves it. Default: `'Stop'` */
  stopLabel?: string;
  className?: string;
}

/**
 * One button for Play and Pause (#726). Its label names what a press does:
 * `playLabel` while stopped or paused, `pauseLabel` while playing and while a
 * play waits to start (`isStarting`), when a press cancels it (#1341; no
 * `aria-pressed`). Play is the Space shortcut's play: the selection if one is
 * highlighted, else from the cursor. It is unavailable (`aria-disabled`, focus
 * kept) while a press would not play (`useIsPlaying().canPlay` is false:
 * under `WebAudioProvider`, before the first ready, #1203).
 *
 * While a take runs its label is `stopLabel`: a press ends and saves the take
 * and stops playback, as `<StopButton />` does; a take that is still starting
 * is cancelled (#1294). A take cannot be paused.
 *
 * A held Enter presses it once, as the shortcuts ignore a held key.
 */
export const PlayPauseButton: React.FC<PlayPauseButtonProps> = ({
  playLabel = 'Play',
  pauseLabel = 'Pause',
  stopLabel = 'Stop',
  className,
}) => {
  const { isPlaying, isStarting, canPlay } = useIsPlaying();
  const { isTakeRunning } = usePlaybackPhaseContext();
  const pauses = isPlaying || isStarting;
  const { pause, stop } = usePlaybackControls();
  const play = usePlayFromSelectionOrCursor();
  const unavailable = !isTakeRunning && !pauses && !canPlay;
  const label = pauses ? pauseLabel : playLabel;

  const handleClick = () => {
    if (isTakeRunning) stop();
    else if (pauses) pause();
    else void play();
  };

  return (
    <BaseControlButton
      ref={stopUnavailableClicks}
      onClick={handleClick}
      onKeyDown={ignoreHeldEnter}
      aria-disabled={unavailable || undefined}
      className={className}
    >
      {isTakeRunning ? stopLabel : label}
    </BaseControlButton>
  );
};

/**
 * Stops playback and returns the cursor to where the play began. Available
 * while playing, while paused and while a play waits to start; unavailable (`aria-disabled`) while stopped
 * (#726). While a take runs it is available, and ends and saves the take (#1294).
 */
export const StopButton: React.FC<{ className?: string }> = ({ className }) => {
  const { phase, isTakeRunning } = usePlaybackPhaseContext();
  const { isStarting } = useIsPlaying();
  const { stop } = usePlaybackControls();
  const unavailable = phase === 'stopped' && !isStarting && !isTakeRunning;

  return (
    <BaseControlButton
      ref={stopUnavailableClicks}
      onClick={() => stop()}
      aria-disabled={unavailable || undefined}
      className={className}
    >
      Stop
    </BaseControlButton>
  );
};

// The four below move the cursor with `seekTo`; a running play goes on from the
// new position. Fast Forward goes to the end of the audio;
// a skip may go past it under WebAudioProvider (no end, #851).

// Unavailable (`aria-disabled`) while a take runs, when `seekTo` does nothing (#1294).
interface SeekButtonProps {
  seek: () => void;
  className?: string;
  children: React.ReactNode;
}

const SeekButton: React.FC<SeekButtonProps> = ({ seek, className, children }) => {
  const { isTakeRunning } = usePlaybackPhaseContext();
  return (
    <BaseControlButton
      ref={stopUnavailableClicks}
      onClick={() => seek()}
      aria-disabled={isTakeRunning || undefined}
      className={className}
    >
      {children}
    </BaseControlButton>
  );
};

export const RewindButton: React.FC<{ className?: string }> = ({ className }) => {
  const { seekTo } = usePlaybackControls();
  const handleClick = () => seekTo(0);

  return (
    <SeekButton seek={handleClick} className={className}>
      Rewind
    </SeekButton>
  );
};

export const FastForwardButton: React.FC<{ className?: string }> = ({ className }) => {
  const { seekTo } = usePlaybackControls();
  // To the end of the loaded audio, under either provider (#851: the
  // multitrack timeline has no end of its own to go to).
  const audioEnd = useAudioEnd();
  const handleClick = () => seekTo(audioEnd);

  return (
    <SeekButton seek={handleClick} className={className}>
      Fast Forward
    </SeekButton>
  );
};

export const SkipBackwardButton: React.FC<{ skipAmount?: number; className?: string }> = ({
  skipAmount = 5,
  className,
}) => {
  const { currentTimeRef } = usePlaybackRefs();
  const { seekTo } = usePlaybackControls();
  const handleClick = () => seekTo(currentTimeRef.current - skipAmount);

  return (
    <SeekButton seek={handleClick} className={className}>
      Skip Backward
    </SeekButton>
  );
};

export const SkipForwardButton: React.FC<{ skipAmount?: number; className?: string }> = ({
  skipAmount = 5,
  className,
}) => {
  const { currentTimeRef } = usePlaybackRefs();
  const { seekTo } = usePlaybackControls();
  const handleClick = () => seekTo(currentTimeRef.current + skipAmount);

  return (
    <SeekButton seek={handleClick} className={className}>
      Skip Forward
    </SeekButton>
  );
};

/**
 * Turns looping on and off. A toggle: its label stays, `aria-pressed` holds the
 * state and `BaseControlButton` draws it (outlined while off, filled while on).
 */
export const LoopButton: React.FC<{
  className?: string;
  /** The label. Default: `'Loop'` */
  children?: React.ReactNode;
}> = ({ className, children = 'Loop' }) => {
  const { isLoopEnabled, loopStart, loopEnd } = useLoop();
  const { setLoopEnabled, setLoopRegion } = useEditorControls();
  const { duration } = useTimeline();

  const hasValidLoopRegion = loopStart !== loopEnd && loopEnd > loopStart;

  const handleClick = () => {
    if (!isLoopEnabled && !hasValidLoopRegion) {
      // Create a default loop region when enabling loop without one
      // Default to first 10 seconds or 25% of duration, whichever is smaller
      const defaultEnd = Math.min(10, duration * 0.25);
      setLoopRegion(0, Math.max(1, defaultEnd)); // At least 1 second
    }
    setLoopEnabled(!isLoopEnabled);
  };

  return (
    <BaseControlButton onClick={handleClick} aria-pressed={isLoopEnabled} className={className}>
      {children}
    </BaseControlButton>
  );
};

export const SetLoopRegionButton: React.FC<{ className?: string }> = ({ className }) => {
  const { selectionStart, selectionEnd } = useSelection();
  const { loopStart, loopEnd } = useLoop();
  const { setLoopRegionFromSelection, clearLoopRegion } = useEditorControls();

  const hasValidSelection = selectionStart !== selectionEnd && selectionEnd > selectionStart;
  const hasLoopRegion = loopStart !== loopEnd && loopEnd > loopStart;

  const handleClick = () => {
    if (hasLoopRegion) {
      clearLoopRegion();
    } else {
      setLoopRegionFromSelection();
    }
  };

  return (
    <BaseControlButton
      ref={stopUnavailableClicks}
      onClick={handleClick}
      onKeyDown={ignoreHeldEnter}
      aria-disabled={(!hasValidSelection && !hasLoopRegion) || undefined}
      className={className}
      title={
        hasLoopRegion
          ? 'Clear loop region'
          : hasValidSelection
            ? 'Set loop region from selection'
            : 'Create a selection first'
      }
    >
      {hasLoopRegion ? 'Clear Loop' : 'Set Loop'}
    </BaseControlButton>
  );
};

export interface ClearAllButtonProps {
  onClearAll: () => void;
  label?: string;
  className?: string;
}

/**
 * Stops playback and calls `onClearAll`, which removes the tracks. It is
 * unavailable (`aria-disabled`, focus kept) while a take keeps its track, from
 * the take's start until it is saved.
 */
export const ClearAllButton: React.FC<ClearAllButtonProps> = ({
  onClearAll,
  label = 'Clear All',
  className,
}) => {
  const { stop } = usePlaybackControls();
  const unavailable = useTakeTrackIds().size > 0;

  const handleClick = useCallback(() => {
    stop();
    onClearAll();
  }, [stop, onClearAll]);

  return (
    <BaseControlButton
      ref={stopUnavailableClicks}
      onClick={handleClick}
      onKeyDown={ignoreHeldEnter}
      aria-disabled={unavailable || undefined}
      className={className}
      title="Remove all tracks"
    >
      {label}
    </BaseControlButton>
  );
};
