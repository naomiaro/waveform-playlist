import { usePlaybackRate } from '../contexts/mediaElementContexts';
import React, { useRef, useEffect, useId } from 'react';
import {
  MasterVolumeControl as BaseMasterVolumeControl,
  TimeFormatSelect as BaseTimeFormatSelect,
  PlaybackRateSelect as BasePlaybackRateSelect,
  AutomaticScrollCheckbox as BaseAutomaticScrollCheckbox,
  SelectionTimeInputs as BaseSelectionTimeInputs,
  formatTime,
  defaultTheme,
} from '@waveform-playlist/ui-components';
import styled from 'styled-components';
import {
  useCurrentTime,
  useSelection,
  usePlaybackControls,
  useEditorControls,
  useDisplaySettings,
  useMixer,
  usePlaybackRefs,
  useIsPlaying,
} from '../contexts/providerContexts';

/**
 * Master volume control that uses the playlist context
 */
export const MasterVolumeControl: React.FC<{ className?: string }> = ({ className }) => {
  const { masterVolume } = useMixer();
  const { setMasterVolume } = useEditorControls();

  return (
    <BaseMasterVolumeControl
      volume={masterVolume}
      onChange={setMasterVolume}
      className={className}
    />
  );
};

/**
 * Time format selector that uses the playlist context
 */
export const TimeFormatSelect: React.FC<{ className?: string }> = ({ className }) => {
  const { timeFormat } = useDisplaySettings();
  const { setTimeFormat } = usePlaybackControls();

  return <BaseTimeFormatSelect value={timeFormat} onChange={setTimeFormat} className={className} />;
};

const PositionDisplay = styled.span`
  font-family: 'Courier New', Monaco, monospace;
  font-size: 1rem;
  font-weight: 600;
  color: ${(props) => props.theme?.textColor || defaultTheme.textColor};
  user-select: none;
`;

export interface AudioPositionProps {
  className?: string;
  /** The readout's name. Default `Audio position`. */
  'aria-label'?: string;
}

/**
 * Audio position display that uses the playlist context.
 * Updates via the shared animation frame registry — no own rAF loop.
 * Direct DOM manipulation avoids React re-renders. A `timer`: a screen
 * reader reads the time when asked, not at every frame (the role is not live).
 */
export const AudioPosition: React.FC<AudioPositionProps> = ({
  className,
  'aria-label': ariaLabel = 'Audio position',
}) => {
  const timeRef = useRef<HTMLSpanElement>(null);
  // The position that is heard, as the playhead beside it.
  const { visualTimeRef, registerFrameCallback, unregisterFrameCallback } = usePlaybackRefs();
  const { isPlaying } = useIsPlaying();
  // Subscribed for the re-render only: what is shown comes from the ref.
  useCurrentTime();
  const { timeFormat: format } = useDisplaySettings();

  // Its own id in the frame registry: under a shared one, a second readout
  // under the same provider replaced the first one's callback.
  const id = useId();

  // Register per-frame callback during playback
  useEffect(() => {
    if (isPlaying) {
      registerFrameCallback(id, ({ visualTime }) => {
        if (timeRef.current) {
          timeRef.current.textContent = formatTime(visualTime, format);
        }
      });
    }
    return () => unregisterFrameCallback(id);
  }, [id, isPlaying, format, registerFrameCallback, unregisterFrameCallback]);

  // Update when stopped (for seeks)
  useEffect(() => {
    if (!isPlaying && timeRef.current) {
      timeRef.current.textContent = formatTime(visualTimeRef.current, format);
    }
  });

  return (
    <PositionDisplay ref={timeRef} className={className} role="timer" aria-label={ariaLabel}>
      {formatTime(visualTimeRef.current, format)}
    </PositionDisplay>
  );
};

/**
 * Playback speed dropdown. MediaElementProvider only (#688).
 * `rates` lists the speeds to offer (default 0.5× to 2×).
 */
export const PlaybackRateSelect: React.FC<{ rates?: readonly number[]; className?: string }> = ({
  rates,
  className,
}) => {
  const { playbackRate, setPlaybackRate } = usePlaybackRate();
  return (
    <BasePlaybackRateSelect
      value={playbackRate}
      onChange={setPlaybackRate}
      rates={rates}
      className={className}
    />
  );
};

/**
 * Selection time inputs bound to the provider: its selection, and its time
 * format (the one `TimeFormatSelect` and `setTimeFormat()` set). `notATime` is
 * shown and spoken for text that is not a time (English by default).
 */
export const SelectionTimeInputs: React.FC<{ className?: string; notATime?: string }> = ({
  className,
  notATime,
}) => {
  const { selectionStart, selectionEnd } = useSelection();
  const { timeFormat } = useDisplaySettings();
  const { setSelection } = usePlaybackControls();

  return (
    <BaseSelectionTimeInputs
      selectionStart={selectionStart}
      selectionEnd={selectionEnd}
      onSelectionChange={setSelection}
      format={timeFormat}
      className={className}
      notATime={notATime}
    />
  );
};

/**
 * Automatic scroll checkbox that uses the playlist context
 * Uses split contexts to avoid re-rendering during animation
 */
export const AutomaticScrollCheckbox: React.FC<{ className?: string }> = ({ className }) => {
  const { isAutomaticScroll } = useDisplaySettings();
  const { setAutomaticScroll } = usePlaybackControls();

  return (
    <BaseAutomaticScrollCheckbox
      checked={isAutomaticScroll}
      onChange={setAutomaticScroll}
      className={className}
    />
  );
};
