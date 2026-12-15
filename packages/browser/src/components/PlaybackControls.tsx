import React, { useCallback } from 'react';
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
  /** The label while playing, when a press pauses. Default: `'Pause'` */
  pauseLabel?: string;
  className?: string;
}

/**
 * One button for Play and Pause (#726). Its label names what a press does:
 * `playLabel` while stopped or paused, `pauseLabel` while playing (no
 * `aria-pressed`). Play is the Space shortcut's play: the selection if one is
 * highlighted, else from the cursor. It is unavailable (`aria-disabled`, focus
 * kept) while a press would not play (`useIsPlaying().canPlay` is false:
 * under `WebAudioProvider`, before the first ready, #1203).
 */
export const PlayPauseButton: React.FC<PlayPauseButtonProps> = ({
  playLabel = 'Play',
  pauseLabel = 'Pause',
  className,
}) => {
  const { isPlaying, canPlay } = useIsPlaying();
  const { pause } = usePlaybackControls();
  const play = usePlayFromSelectionOrCursor();
  const unavailable = !isPlaying && !canPlay;

  return (
    <BaseControlButton
      ref={stopUnavailableClicks}
      onClick={() => (isPlaying ? pause() : play())}
      aria-disabled={unavailable || undefined}
      className={className}
    >
      {isPlaying ? pauseLabel : playLabel}
    </BaseControlButton>
  );
};

/**
 * Stops playback and returns the cursor to where the play began. Available
 * while playing and while paused; unavailable (`aria-disabled`) while stopped
 * (#726).
 */
export const StopButton: React.FC<{ className?: string }> = ({ className }) => {
  const { phase } = usePlaybackPhaseContext();
  const { stop } = usePlaybackControls();
  const unavailable = phase === 'stopped';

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

// The four below move the cursor with `seekTo`, which restarts playback at the
// new position when it is running. Fast Forward goes to the end of the audio;
// a skip may go past it under WebAudioProvider (no end, #851).

export const RewindButton: React.FC<{ className?: string }> = ({ className }) => {
  const { seekTo } = usePlaybackControls();
  const handleClick = () => seekTo(0);

  return (
    <BaseControlButton onClick={handleClick} className={className}>
      Rewind
    </BaseControlButton>
  );
};

export const FastForwardButton: React.FC<{ className?: string }> = ({ className }) => {
  const { seekTo } = usePlaybackControls();
  // To the end of the loaded audio, under either provider (#851: the
  // multitrack timeline has no end of its own to go to).
  const audioEnd = useAudioEnd();
  const handleClick = () => seekTo(audioEnd);

  return (
    <BaseControlButton onClick={handleClick} className={className}>
      Fast Forward
    </BaseControlButton>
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
    <BaseControlButton onClick={handleClick} className={className}>
      Skip Backward
    </BaseControlButton>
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
    <BaseControlButton onClick={handleClick} className={className}>
      Skip Forward
    </BaseControlButton>
  );
};

export const LoopButton: React.FC<{ className?: string }> = ({ className }) => {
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
    <BaseControlButton
      onClick={handleClick}
      className={className}
      title={isLoopEnabled ? 'Disable loop' : 'Enable loop'}
    >
      {isLoopEnabled ? 'Loop On' : 'Loop Off'}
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

export const ClearAllButton: React.FC<ClearAllButtonProps> = ({
  onClearAll,
  label = 'Clear All',
  className,
}) => {
  const { stop } = usePlaybackControls();

  const handleClick = useCallback(() => {
    stop();
    onClearAll();
  }, [stop, onClearAll]);

  return (
    <BaseControlButton onClick={handleClick} className={className} title="Remove all tracks">
      {label}
    </BaseControlButton>
  );
};
