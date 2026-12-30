/**
 * Flexible API Example
 *
 * Demonstrates advanced customization with the flexible hooks API:
 * - Custom track control rendering with Radix UI
 * - Custom timestamp formatting
 * - Using individual hooks for fine-grained control
 * - Custom UI components instead of pre-built buttons
 * - Full theming customization
 */

import { sitePath } from '../../utils/sitePath';
import React, { useCallback, useId, useRef, useEffect, useState } from 'react';
import styled from 'styled-components';
import { Theme, Button, Flex, Card, Text, Separator, Slider, Select, Switch, TextField } from '@radix-ui/themes';
import {
  PlayIcon,
  PauseIcon,
  StopIcon,
  MagnifyingGlassPlusIcon,
  MagnifyingGlassMinusIcon,
  SpeakerHighIcon,
  SkipBackIcon,
  SkipForwardIcon,
  CaretDoubleLeftIcon,
  CaretDoubleRightIcon,
  LightbulbIcon,
  ArrowsClockwiseIcon
} from '@phosphor-icons/react';
import '@radix-ui/themes/styles.css';
import {
  usePlaybackControls,
  useCurrentTime,
  useSelection,
  KeyboardShortcuts,
  useDisplaySettings,
  usePlaybackRefs,
  useIsPlaying,
  WaveformTimescale,
  WaveformTracks,
  WaveformSelection,
  WaveformPlayhead,
  WaveformClipHeaders,
  WaveformViewOptions,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  useEditorControls,
  ClipInteractionProvider,
  useTimeline,
  useMixer,
  useTrack,
  useLoop,
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
  useCreateArrangement,
  useArrangementSources,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { audioTrack, createMixerGesture, ignoreHeldEnter, isComposingKey } from '@waveform-playlist/core';
import type { AudioTrackOptions } from '@waveform-playlist/core';
import {
  PlayheadWithMarker,
  formatTime,
  parseTime,
  type TimeFormat,
} from '@waveform-playlist/ui-components';
import { useDocusaurusTheme } from '../../hooks/useDocusaurusTheme';
import { findFailedSource } from './SourceLoadError';

const Container = styled.div`
  max-width: 1400px;
  margin: 0 auto;
`;

const TimeDisplay = styled.div`
  font-family: 'SF Mono', 'Monaco', 'Inconsolata', 'Fira Code', monospace;
  font-size: 1.25rem;
  font-weight: 600;
  color: var(--accent-11);
  min-width: 100px;
  text-align: center;
`;

/**
 * Animated time display that updates via requestAnimationFrame for smooth 60fps updates.
 * Uses direct DOM manipulation instead of React state to avoid throttling.
 */
interface AnimatedTimeDisplayProps {
  duration: number;
  format: TimeFormat;
}

const AnimatedTimeDisplayComponent: React.FC<AnimatedTimeDisplayProps> = ({ duration, format }) => {
  const timeRef = useRef<HTMLSpanElement>(null);
  const animationFrameRef = useRef<number | null>(null);
  // The position that is heard, as the playhead draws it.
  const { visualTimeRef } = usePlaybackRefs();
  const { isPlaying } = useIsPlaying();
  // Where the cursor rests. It changes on a seek, a pause and a stop (not
  // during playback), which is when the stopped display below must update.
  const { currentTime } = useCurrentTime();

  const formattedDuration = formatTime(duration, format);

  useEffect(() => {
    const updateTime = () => {
      if (timeRef.current) {
        timeRef.current.textContent = formatTime(visualTimeRef.current, format);
      }

      if (isPlaying) {
        animationFrameRef.current = requestAnimationFrame(updateTime);
      }
    };

    if (isPlaying) {
      animationFrameRef.current = requestAnimationFrame(updateTime);
    } else {
      updateTime();
    }

    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
    };
  }, [isPlaying, format, visualTimeRef]);

  // Update when stopped (for seeks)
  useEffect(() => {
    if (!isPlaying && timeRef.current) {
      timeRef.current.textContent = formatTime(currentTime, format);
    }
  }, [isPlaying, currentTime, format]);

  return (
    <TimeDisplay>
      <span ref={timeRef} data-testid="time-display">{formatTime(currentTime, format)}</span> / {formattedDuration}
    </TimeDisplay>
  );
};

const VolumeDisplay = styled.div`
  font-size: 0.875rem;
  color: var(--gray-11);
  font-weight: 500;
  min-width: 45px;
  text-align: right;
`;

// Styled components for custom track controls - compact horizontal layout
const TrackControlsContainer = styled.div`
  padding: 0.25rem 0.4rem;
  background: linear-gradient(135deg, #2c3e50 0%, #1a252f 100%);
  color: white;
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 0.4rem;
  /* The slot is as wide as the column and as tall as the row. */
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  border-right: 1px solid rgba(255, 255, 255, 0.08);
  box-shadow: 2px 0 8px rgba(0, 0, 0, 0.15);
  transition: all 0.2s ease;

  &:hover {
    background: linear-gradient(135deg, #34495e 0%, #1f2d3a 100%);
  }
`;

const TrackTitle = styled.span`
  font-size: 0.65rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 45px;
  max-width: 50px;
`;

const TrackButtonsRow = styled.div`
  display: flex;
  gap: 0.2rem;
`;

// White text on Radix's solid green and red is 3.15:1 and 3.9:1: these fills
// are the next step of the same scales (4.5:1 or more), in both themes.
const SOLID_GREEN = '#218358';
const SOLID_RED = '#ce2c31';

// Radix Themes gives a Slider's props to its root, and the thumb, which has the
// slider role, takes no name from there: it is set on the thumb itself.
const NamedSlider: React.FC<{ name: string } & React.ComponentProps<typeof Slider>> = ({
  name,
  ...props
}) => {
  const nameThumb = useCallback(
    (root: HTMLDivElement | null) => {
      root?.querySelector('[role="slider"]')?.setAttribute('aria-label', name);
    },
    [name]
  );
  return <Slider ref={nameThumb} {...props} />;
};

const VolumeSliderContainer = styled.div`
  flex: 1;
  min-width: 40px;
`;

// Grungy timestamp style for Berlin underground aesthetic
const GrungyTimestamp = styled.div<{ $left: number }>`
  position: absolute;
  left: ${props => props.$left + 4}px;
  font-size: 0.7rem;
  font-family: 'Courier New', monospace;
  font-weight: 700;
  color: #bdc3c7;
  text-shadow:
    1px 1px 0 rgba(0, 0, 0, 0.8),
    -1px -1px 0 rgba(0, 0, 0, 0.3);
  letter-spacing: 0.05em;
  opacity: 0.9;

  &::before {
    content: '//';
    color: #5dade2;
    margin-right: 2px;
    opacity: 0.7;
  }
`;

// Custom Track Controls Component - compact horizontal layout
// Rendered once per track by <WaveformTrackControls>; useTrack() is the track.
const CustomTrackControls: React.FC = () => {
  const { name: trackName, muted, soloed, volume, setMuted, setSoloed, setVolume } = useTrack();
  // One gesture per slider: the moves of one drag are one undo step.
  const [gesture] = useState(createMixerGesture);

  return (
    <TrackControlsContainer>
      <TrackTitle title={trackName}>{trackName}</TrackTitle>
      {/* A held Enter flips M or S once. */}
      <TrackButtonsRow onKeyDown={ignoreHeldEnter}>
        <Button
          size="1"
          variant={muted ? "solid" : "outline"}
          color={muted ? "red" : "gray"}
          onClick={() => setMuted(!muted)}
          style={{
            padding: '0 0.4rem',
            minWidth: 0,
            ...(muted && { backgroundColor: SOLID_RED }),
            ...(!muted && { color: 'rgba(255,255,255,0.9)', borderColor: 'rgba(255,255,255,0.4)' })
          }}
        >
          M
        </Button>
        <Button
          size="1"
          variant={soloed ? "solid" : "outline"}
          color={soloed ? "amber" : "gray"}
          onClick={() => setSoloed(!soloed)}
          style={{
            padding: '0 0.4rem',
            minWidth: 0,
            ...(!soloed && { color: 'rgba(255,255,255,0.9)', borderColor: 'rgba(255,255,255,0.4)' })
          }}
        >
          S
        </Button>
      </TrackButtonsRow>
      <VolumeSliderContainer>
        {/* Radix's Slider is not an <input>, so gesture.attach() does not apply:
            the gesture ends where a drag or a key press ends. */}
        <NamedSlider
          name={'Volume, ' + trackName}
          value={[volume * 100]}
          onValueChange={([v]) => setVolume(v / 100, { gesture: gesture.id })}
          onPointerUp={() => gesture.end()}
          onPointerCancel={() => gesture.end()}
          onKeyUp={() => gesture.end()}
          onBlur={() => gesture.end()}
          min={0}
          max={100}
          step={1}
          size="1"
        />
      </VolumeSliderContainer>
    </TrackControlsContainer>
  );
};

// Keeps the space of a field's message free, as high as the text needs: a
// message that moved the page when the focus leaves the field would move the
// button that is being pressed.
const MessageSpace = styled.span`
  display: grid;
  width: 140px;
  font-size: var(--font-size-1);
  line-height: var(--line-height-1);
  letter-spacing: var(--letter-spacing-1);
  white-space: normal;

  &::before {
    content: attr(data-message);
    visibility: hidden;
  }

  &::before,
  & > * {
    grid-area: 1 / 1;
  }
`;

// What is typed in a time field. `refusedAt` is the value of the field when the
// text was refused as no time; null while it is typed.
interface TimeDraft {
  text: string;
  format: TimeFormat;
  refusedAt: number | null;
}

// A Radix text field for one time, which works like the library's TimeInput.
// Only the text being typed is state; otherwise the field shows `value`. Enter
// and leaving the field commit it and Escape puts the time back. Text that is
// not a time (parseTime gives null) stays, with a message, until it is changed.
// A change of the format, or of the value under refused text, drops the text.
const TimeField: React.FC<{
  value: number;
  format: TimeFormat;
  placeholder: string;
  onCommit: (seconds: number) => void;
}> = ({ value, format, placeholder, onCommit }) => {
  const messageId = useId();
  const [draft, setDraft] = useState<TimeDraft | null>(null);
  const isOver =
    draft !== null &&
    (draft.format !== format || (draft.refusedAt !== null && draft.refusedAt !== value));
  if (isOver) setDraft(null);
  const shown = formatTime(value, format);
  const isRefused = draft !== null && draft.refusedAt !== null;
  const message = 'Not a time. Write it like ' + formatTime(83.5, format);

  const commit = () => {
    if (draft === null) return;
    const seconds = parseTime(draft.text, format);
    if (seconds === null) {
      setDraft({ ...draft, refusedAt: value });
      return;
    }
    setDraft(null);
    if (seconds !== value) onCommit(seconds);
  };

  return (
    <Flex direction="column" gap="1">
      <TextField.Root
        value={draft?.text ?? shown}
        onChange={(e) => {
          const text = e.target.value;
          setDraft(text === shown ? null : { text, format, refusedAt: null });
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (isComposingKey(e.nativeEvent)) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          } else if (e.key === 'Escape' && draft !== null) {
            e.preventDefault();
            setDraft(null);
          }
        }}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        aria-label={'Selection ' + placeholder.toLowerCase()}
        aria-invalid={isRefused || undefined}
        aria-describedby={isRefused ? messageId : undefined}
        size="2"
        style={{ width: '140px' }}
      />
      {/* Drawn only with a message: VoiceOver's cursor stops at an empty alert. */}
      <MessageSpace data-message={message}>
        {isRefused && (
          <Text id={messageId} role="alert" size="1">
            {message}
          </Text>
        )}
      </MessageSpace>
    </Flex>
  );
};

// Custom Selection Time Inputs using Radix UI
const CustomSelectionInputs: React.FC = () => {
  const { selectionStart, selectionEnd } = useSelection();
  const { setSelection } = usePlaybackControls();
  const { timeFormat } = useDisplaySettings();
  const format = timeFormat as TimeFormat;

  return (
    <Flex gap="2" align="start">
      <TimeField
        value={selectionStart}
        format={format}
        placeholder="Start"
        onCommit={(start) => setSelection(start, selectionEnd)}
      />
      <Text size="2" color="gray" style={{ lineHeight: 'var(--space-6)' }}>to</Text>
      <TimeField
        value={selectionEnd}
        format={format}
        placeholder="End"
        onCommit={(end) => setSelection(selectionStart, end)}
      />
    </Flex>
  );
};

// Main Example Content Component - Using individual hooks with Radix UI
const FlexibleApiContent: React.FC = () => {
  const { play, pause, stop, seekTo, setTimeFormat, setAutomaticScroll } = usePlaybackControls();
  const { setMasterVolume, setLoopEnabled, setLoopRegion, zoomIn, zoomOut } = useEditorControls();
  const { currentTimeRef } = usePlaybackRefs();
  const { timeFormat, isAutomaticScroll } = useDisplaySettings();
  const { duration } = useTimeline();
  const { masterVolume } = useMixer();
  const { isLoopEnabled, loopStart, loopEnd } = useLoop();
  const { selectionStart, selectionEnd } = useSelection();
  const format = timeFormat as TimeFormat;

  // Navigation handlers using seekTo
  const handleRewind = () => seekTo(0);
  const handleFastForward = () => seekTo(duration);
  const handleSkipBackward = () => seekTo(currentTimeRef.current - 5);
  const handleSkipForward = () => seekTo(currentTimeRef.current + 5);

  // Play handler that respects selection
  const handlePlay = async () => {
    if (selectionStart !== selectionEnd && selectionEnd > selectionStart) {
      // Play only the selected region
      const selectionDuration = selectionEnd - selectionStart;
      await play(selectionStart, selectionDuration);
    } else {
      // Play from current position to the end
      await play(currentTimeRef.current);
    }
  };

  return (
    <Flex direction="column" gap="3">
      {/* Main Transport Controls */}
      <Card>
        <Flex gap="3" align="center" wrap="wrap">
          <Flex gap="2">
            <Button onClick={handleRewind} variant="soft" highContrast size="2">
              <CaretDoubleLeftIcon size={16} weight="light" />
              Rewind
            </Button>
            <Button onClick={handleSkipBackward} variant="soft" highContrast size="2">
              <SkipBackIcon size={16} weight="light" />
              Skip -5s
            </Button>
            <Button onClick={handlePlay} variant="solid" color="green" style={{ backgroundColor: SOLID_GREEN }} size="2">
              <PlayIcon size={16} weight="fill" />
              Play
            </Button>
            <Button onClick={() => pause()} variant="soft" highContrast color="amber" size="2">
              <PauseIcon size={16} weight="fill" />
              Pause
            </Button>
            <Button onClick={() => stop()} variant="soft" highContrast color="red" size="2">
              <StopIcon size={16} weight="fill" />
              Stop
            </Button>
            <Button onClick={handleSkipForward} variant="soft" highContrast size="2">
              <SkipForwardIcon size={16} weight="light" />
              Skip +5s
            </Button>
            <Button onClick={handleFastForward} variant="soft" highContrast size="2">
              <CaretDoubleRightIcon size={16} weight="light" />
              Fast Forward
            </Button>
            <Button
              onClick={() => {
                if (!isLoopEnabled && loopStart === loopEnd) {
                  // Create a default loop region when enabling loop without one
                  const defaultEnd = Math.min(10, duration * 0.25);
                  setLoopRegion(0, Math.max(1, defaultEnd));
                }
                setLoopEnabled(!isLoopEnabled);
              }}
              variant={isLoopEnabled ? "solid" : "soft"}
              color={isLoopEnabled ? "green" : "gray"}
              highContrast={!isLoopEnabled}
              style={isLoopEnabled ? { backgroundColor: SOLID_GREEN } : undefined}
              size="2"
              aria-pressed={isLoopEnabled}
              onKeyDown={ignoreHeldEnter}
            >
              <ArrowsClockwiseIcon size={16} weight={isLoopEnabled ? "fill" : "light"} />
              Loop
            </Button>
          </Flex>
        </Flex>
      </Card>

      {/* Zoom and View Controls */}
      <Card>
        <Flex gap="3" align="center" wrap="wrap">
          <Flex gap="2" align="center">
            <Text size="2" color="gray">Zoom:</Text>
            <Button onClick={zoomIn} size="2" variant="soft" highContrast>
              <MagnifyingGlassPlusIcon size={16} weight="light" />
              In
            </Button>
            <Button onClick={zoomOut} size="2" variant="soft" highContrast>
              <MagnifyingGlassMinusIcon size={16} weight="light" />
              Out
            </Button>
          </Flex>

          <Separator orientation="vertical" />

          <Flex gap="2" align="center">
            <Text size="2" color="gray">Auto-scroll:</Text>
            <Switch
              aria-label="Auto-scroll"
              checked={isAutomaticScroll}
              onCheckedChange={setAutomaticScroll}
              onKeyDown={ignoreHeldEnter}
            />
          </Flex>

          <Separator orientation="vertical" />

          <Flex gap="2" align="center" style={{ minWidth: '200px' }}>
            <SpeakerHighIcon size={16} weight="light" />
            <Text size="2" color="gray">Volume:</Text>
            <NamedSlider
              name="Master volume"
              value={[masterVolume * 100]}
              onValueChange={([v]) => setMasterVolume(v / 100)}
              min={0}
              max={100}
              step={1}
              style={{ flex: 1 }}
            />
            <VolumeDisplay>{Math.round(masterVolume * 100)}%</VolumeDisplay>
          </Flex>
        </Flex>
      </Card>

      <ClipInteractionProvider>
        <KeyboardShortcuts playback clipSplitting undo />
        <WaveformViewOptions waveHeight={40} barWidth={1} barGap={0}>
          <WaveformRoot>
            <WaveformTimescale
              renderTick={(label, pixelPosition) => {
                return <GrungyTimestamp $left={pixelPosition}>{label}</GrungyTimestamp>;
              }}
            />
            <WaveformLoopRegion />
            <WaveformTrackControls width={160}>
              <CustomTrackControls />
            </WaveformTrackControls>
            <WaveformTracks>
              <WaveformClipHeaders />
            </WaveformTracks>
            <WaveformSelection />
            <WaveformPlayhead renderPlayhead={(props) => <PlayheadWithMarker {...props} />} />
          </WaveformRoot>
        </WaveformViewOptions>
      </ClipInteractionProvider>

      {/* Time Controls Bar */}
      <Card>
        {/* Aligned on the text: under the time fields is the free space of their message */}
        <Flex gap="3" align="baseline" justify="center" wrap="wrap">
          <AnimatedTimeDisplayComponent duration={duration} format={format} />

          <Separator orientation="vertical" />

          <Flex gap="2" align="center">
            <Text size="2" color="gray">Time Format:</Text>
            <Select.Root value={timeFormat} onValueChange={(v) => setTimeFormat(v as TimeFormat)}>
              <Select.Trigger aria-label="Time format" />
              <Select.Content>
                <Select.Item value="seconds">Seconds</Select.Item>
                <Select.Item value="hh:mm:ss">hh:mm:ss</Select.Item>
                <Select.Item value="hh:mm:ss.u">hh:mm:ss.u</Select.Item>
                <Select.Item value="hh:mm:ss.uu">hh:mm:ss.uu</Select.Item>
                <Select.Item value="hh:mm:ss.uuu">hh:mm:ss.uuu</Select.Item>
              </Select.Content>
            </Select.Root>
          </Flex>

          <Separator orientation="vertical" />

          <Flex gap="2" align="baseline">
            <Text size="2" color="gray">Selection Range:</Text>
            <CustomSelectionInputs />
          </Flex>
        </Flex>
      </Card>
    </Flex>
  );
};

// Albert Kader "Ubiquitous" - all 11 tracks
const audioConfigs: AudioTrackOptions[] = [
  { src: sitePath('/media/audio/AlbertKader_Ubiquitous/01_Kick.opus'), name: 'Kick' },
  { src: sitePath('/media/audio/AlbertKader_Ubiquitous/02_HiHat1.opus'), name: 'HiHat 1' },
  { src: sitePath('/media/audio/AlbertKader_Ubiquitous/03_HiHat2.opus'), name: 'HiHat 2' },
  { src: sitePath('/media/audio/AlbertKader_Ubiquitous/04_Claps.opus'), name: 'Claps' },
  { src: sitePath('/media/audio/AlbertKader_Ubiquitous/05_SFX1.opus'), name: 'SFX 1' },
  { src: sitePath('/media/audio/AlbertKader_Ubiquitous/06_SFX2.opus'), name: 'SFX 2' },
  { src: sitePath('/media/audio/AlbertKader_Ubiquitous/07_Shakers.opus'), name: 'Shakers' },
  { src: sitePath('/media/audio/AlbertKader_Ubiquitous/08_Bass.opus'), name: 'Bass' },
  { src: sitePath('/media/audio/AlbertKader_Ubiquitous/09_Synth1_Unmodulated.opus'), name: 'Synth 1' },
  { src: sitePath('/media/audio/AlbertKader_Ubiquitous/10_Synth2_PitchModulated.opus'), name: 'Synth 2 Mod' },
  { src: sitePath('/media/audio/AlbertKader_Ubiquitous/11_Synth2.opus'), name: 'Synth 2' },
];

// Main Example Component
export function FlexibleApiExample() {
  const { theme, isDarkMode: isDark } = useDocusaurusTheme();

  // Custom theme with dark blue/teal aesthetic (matching old flexible-api example)
  const customTheme = {
    ...theme,
    // Inverted mode: waveOutlineColor is the background around the bars, waveFillColor the bars
    waveformDrawMode: 'inverted' as const,
    // Waveforms - Dark blue background with light blue bars
    waveOutlineColor: '#1e3a5f',
    waveFillColor: '#5dade2',
    waveProgressColor: '#e74c3c',
    selectedWaveOutlineColor: '#3a5a8f', // Brighter blue for selected waveforms
    selectedWaveFillColor: '#5dade2',
    // The tracks area and a selected row, in this palette (without them a
    // selected row takes the site theme's light tint, under the see-through
    // selected clip header too)
    tracksBackgroundColor: '#16304f',
    selectedTrackBackground: '#2c4a78',
    // Trim handle line, against the clip on its inner side: white is the best
    // one colour, but only 2.46:1 against the bars (#5dade2); 3.82:1 or more
    // against the rest (the played bars 3.82, a selected clip header 5.75,
    // the blue around the bars 11.5, the selected 6.91, a clip header 11.31).
    // No colour reaches 3:1 against both the bars and the blue around them
    // (#1e3a5f), which are 4.68:1 apart. Its outer side borders the rows
    // (13.38 and 8.91 here), the grid or the next clip.
    clipBoundaryColor: '#ffffff',

    // Playback UI - Red accents for contrast
    playheadColor: '#8b0000', // Dark red playhead
    selectionColor: 'rgba(231, 76, 60, 0.5)', // Light red selection

    // Track controls - Subtle blue tint for selected tracks
    selectedTrackControlsBackground: 'rgba(52, 152, 219, 0.2)',
    // The mark of the selected track: white, since the editor is dark on the
    // light page too (the theme's own mark is under 3:1 against the blue row)
    selectedTrackIndicatorColor: '#ffffff',

    // Clip headers - Dark blue-gray with grungy monospace font
    clipHeaderBackgroundColor: 'rgba(44, 62, 80, 0.85)',
    clipHeaderBorderColor: 'rgba(93, 173, 226, 0.4)',
    clipHeaderTextColor: '#ecf0f1',
    clipHeaderFontFamily: '"Courier New", monospace',
    selectedClipHeaderBackgroundColor: 'rgba(52, 152, 219, 0.4)',

    // Timescale
    timeColor: '#ecf0f1',
    timescaleBackgroundColor: '#2c3e50',
  };

  // The arrangement owns the tracks and loads their audio - each row is empty
  // until its audio has loaded (a placeholder is drawn only for a clip with a
  // `duration` or peaks)
  const arrangement = useCreateArrangement(() => audioConfigs.map((config) => audioTrack(config)));
  const createAdapter = useToneAdapter({ sampleRate: 48000 });
  const sources = useArrangementSources(arrangement);
  const failed = findFailedSource(sources);

  return (
    <Theme appearance={isDark ? 'dark' : 'light'} accentColor="blue" grayColor="slate" radius="medium">
      <Container>
        {failed && (
          <Card style={{ background: 'var(--red-3)', border: '1px solid var(--red-6)', marginBottom: '1rem' }}>
            <Flex align="center" gap="3">
              <Text size="3" color="red">
                Error loading audio: {failed.message}
              </Text>
              <Button size="1" variant="soft" highContrast color="red" onClick={() => arrangement.retry(failed.src)}>
                Retry
              </Button>
            </Flex>
          </Card>
        )}
        <WebAudioProvider
          arrangement={arrangement}
          createAdapter={createAdapter}
          sampleRate={48000}
          samplesPerPixel={512}
          mono
          automaticScroll
          theme={customTheme}
        >
          <FlexibleApiContent />
        </WebAudioProvider>

        <Card style={{ marginTop: '2rem', background: 'var(--gray-2)' }}>
          <Flex direction="column" gap="2">
            <Text size="3" weight="bold"><LightbulbIcon size={18} weight="light" style={{ marginRight: '4px', verticalAlign: 'text-bottom' }} /> About This Example</Text>
            <Text size="2" color="gray">
              This example demonstrates the <strong>flexible hooks API</strong> - using individual hooks to build
              completely custom controls with Radix UI components. Instead of using pre-built components like
              <code>PlayPauseButton</code> or <code>AudioPosition</code>, this example shows:
            </Text>
            <ul style={{ margin: 0, paddingLeft: '1.5rem' }}>
              <li><Text size="2" color="gray"><code>usePlaybackControls()</code> - Get <code>play</code>, <code>pause</code>, <code>stop</code> functions; <code>useEditorControls()</code> - Get the mixer, zoom and loop setters</Text></li>
              <li><Text size="2" color="gray"><code>useIsPlaying()</code> and <code>usePlaybackRefs()</code> - Get <code>isPlaying</code>, and <code>visualTimeRef</code> for the position to show, <code>currentTimeRef</code> for the one to play or seek from</Text></li>
              <li><Text size="2" color="gray"><code>useTimeline()</code> and <code>useMixer()</code> - Get <code>duration</code>, <code>tracks</code>, <code>masterVolume</code></Text></li>
              <li><Text size="2" color="gray"><code>useTrack()</code> - Inside the track controls: the track's name, <code>muted</code>, <code>soloed</code>, <code>volume</code> and their setters</Text></li>
              <li><Text size="2" color="gray"><code>useDisplaySettings()</code>, <code>useAudioSettings()</code> and <code>useLoop()</code> - Get <code>timeFormat</code>, <code>isAutomaticScroll</code>, <code>sampleRate</code>, and the loop region</Text></li>
              <li><Text size="2" color="gray"><code>useSelection()</code> - Get <code>selectionStart</code> and <code>selectionEnd</code></Text></li>
              <li><Text size="2" color="gray"><code>useTimeFormat()</code> - Get <code>formatTime</code> and <code>parseTime</code> for time display/input</Text></li>
              <li><Text size="2" color="gray"><code>renderPlayhead</code> - Custom playhead with triangle marker (see <code>PlayheadWithMarker</code>)</Text></li>
              <li><Text size="2" color="gray">Radix UI components (<code>Button</code>, <code>Slider</code>, <code>Switch</code>, <code>Select</code>)</Text></li>
            </ul>
            <Text size="2" color="gray">
              This gives you maximum flexibility - use any UI library (Radix, Material-UI, Chakra, etc.) and build exactly the interface you want!
            </Text>
          </Flex>
        </Card>

        <Card style={{ marginTop: '1rem', background: 'var(--gray-2)' }}>
          <Flex direction="column" gap="2">
            <Text size="3" weight="bold">⌨️ Keyboard Shortcuts</Text>
            <Flex gap="4" wrap="wrap">
              <Flex direction="column" gap="1">
                <Text size="2" weight="bold" color="gray">Playback</Text>
                <Text size="2" color="gray"><code>Space</code> — Play / Pause</Text>
                <Text size="2" color="gray"><code>Escape</code> — Stop</Text>
                <Text size="2" color="gray"><code>0</code> — Rewind to start</Text>
                <Text size="2" color="gray"><strong>Loop</strong> — Toggle loop for selection</Text>
              </Flex>
              <Flex direction="column" gap="1">
                <Text size="2" weight="bold" color="gray">Editing</Text>
                <Text size="2" color="gray"><code>S</code> — Split clip at playhead</Text>
              </Flex>
              <Flex direction="column" gap="1">
                <Text size="2" weight="bold" color="gray">Clip Interactions</Text>
                <Text size="2" color="gray"><strong>Drag clip header</strong> — Move clip along timeline</Text>
                <Text size="2" color="gray"><strong>Drag clip edges</strong> — Trim clip boundaries</Text>
                <Text size="2" color="gray"><strong>Click waveform</strong> — Position playhead</Text>
              </Flex>
            </Flex>
          </Flex>
        </Card>
      </Container>
    </Theme>
  );
}
