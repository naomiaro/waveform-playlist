/**
 * The pieces of a track's control panel (#687). Each is bound to the track
 * whose panel it is rendered in (`useTrack()`), takes no prop for the track,
 * and is drawn by being rendered among the children of
 * `<WaveformTrackControls>`.
 */
import type { TrackId } from '@waveform-playlist/core';
import React, {
  Fragment,
  isValidElement,
  use,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  callTextFunction,
  createMixerGesture,
  DEFAULT_TRACK_CONTROL_TEXT,
  readableText,
  trackControlName,
  MIN_TARGET_SIZE,
} from '@waveform-playlist/core';
import {
  Button,
  CloseButton,
  stopUnavailableClicks,
  ReorderRail,
  Slider,
  SliderWrapper,
  TrackMenu,
  VolumeDownIcon,
  VolumeUpIcon,
} from '../ui/index';
import { TrackControlsSharedContext, useTrack } from './trackContext';
import { useTrackReorderHandle } from '../hooks/useTrackReorderHandle';
import { useClipInteraction } from '../contexts/ClipInteractionContext';
import { useTakeTrackIds } from '../contexts/providerContexts';
import { warnOnce } from './partWarnings';
import { SELECTED_TRACK_MARK_Z_INDEX } from './visualizationLayout';

/** A function of the app's that gives a text from the track's name or a value. */
type TextFunction<A> = (arg: A) => string;

/**
 * The app's text function's text, or `undefined` when there is no function,
 * when it throws or returns something that is not a string (core's
 * `callTextFunction`; one development warning per piece and prop, whatever
 * the detail), and when the text is empty or only whitespace (core's
 * `readableText`; no warning). The caller falls back to its default, as
 * dawcore's track controls do.
 */
function appText<A>(
  fn: TextFunction<A> | undefined,
  arg: A,
  piece: string,
  prop: string
): string | undefined {
  if (typeof fn !== 'function') return undefined;
  return readableText(
    callTextFunction(fn, arg, (detail) => {
      try {
        if (process.env.NODE_ENV !== 'production') {
          warnOnce(
            `The track control prop ${prop} of <${piece}> ${detail}; the default is used.`,
            `track-control-text:${piece}:${prop}`
          );
        }
      } catch {
        // No `process` (no bundler): a production page.
      }
    })
  );
}

/**
 * The text a visible word renders as, when it is only text: a string or a
 * number, or an array or fragment of them (`{['Stu', 'mm']}`, `<>Stumm</>`);
 * `null`, `undefined` and booleans render nothing. `undefined` for anything
 * else (an element such as an icon or a translation component).
 */
function textOf(node: ReactNode): string | undefined {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) {
    let text = '';
    for (const child of node) {
      const part = textOf(child as ReactNode);
      if (part === undefined) return undefined;
      text += part;
    }
    return text;
  }
  if (isValidElement<{ children?: ReactNode }>(node) && node.type === Fragment) {
    return textOf(node.props.children);
  }
  return undefined;
}

/**
 * A mix control's spoken name: the app's `label` (when it gives a text that
 * is not blank), else its visible word when that is text, else the English
 * word, followed by the track's name (`Mute, Vocals`; core's
 * `trackControlName`, the order dawcore's controls speak in). A visible word
 * that is not text with no `label` warns once in development: the spoken
 * name then starts with the English word, not the one shown.
 */
function spokenName(
  label: TextFunction<string> | undefined,
  children: ReactNode,
  englishWord: string,
  trackName: string,
  piece: string
): string {
  const fromLabel = appText(label, trackName, piece, 'label');
  if (fromLabel) return fromLabel;
  const text = textOf(children);
  if (text === undefined) {
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnOnce(
          `The track control prop children of <${piece}> is not text, so the spoken name ` +
            `starts with "${englishWord}"; pass label to name it with the word it shows.`,
          `track-control-text:${piece}:children`
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
  }
  const word = (text !== undefined ? readableText(text) : undefined) ?? englishWord;
  return trackControlName(word, trackName);
}

export interface TrackToggleButtonProps {
  /**
   * The visible word. Default `Mute` (`<TrackMuteButton>`) or `Solo`
   * (`<TrackSoloButton>`). Text (a string, a number, or an array or fragment
   * of them) is also spoken, before the track's name; other content (an icon,
   * a translation component) is spoken as the English word, so give `label`
   * with it (one development warning without).
   */
  children?: ReactNode;
  /**
   * The spoken name, from the track's name. Default: the visible word when
   * it is text (else the English word), a comma and the track's name:
   * `Mute, Vocals`. Keep the visible word in it, at the start, for voice
   * control ("click Mute"). A function that throws or returns no string, or
   * an empty or blank one, gives the default.
   */
  label?: (trackName: string) => string;
}

export interface TrackSliderProps {
  /**
   * The spoken name, from the track's name. Default `Volume, Vocals`
   * (`<TrackVolumeSlider>`) or `Pan, Vocals` (`<TrackPanSlider>`). A function
   * that throws or returns no string, or an empty or blank one, gives the
   * default.
   */
  label?: (trackName: string) => string;
  /**
   * The spoken value (`aria-valuetext`), from the slider's value. Default
   * `75%` for the volume (0 to 1), `Left 30`, `Centre` or `Right 30` for the
   * pan (-1 to 1). A function that throws or returns no string, or an empty
   * or blank one, gives the default.
   */
  formatValueText?: (value: number) => string;
}

const NAME_STYLE = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  // Room for a remove button on the left and the track menu on the right.
  padding: `0 ${MIN_TARGET_SIZE}px`,
  display: 'block',
} as const;

/** The track's name, on one line, cut off with an ellipsis. */
export const TrackName: React.FC = () => {
  const { name } = useTrack();
  return (
    <span data-track-name="" style={NAME_STYLE}>
      {name}
    </span>
  );
};

/**
 * Mutes and unmutes the track. Unavailable (`aria-disabled`) while a take is
 * recorded onto the track (`useTrack().isRecording`): the take plays the
 * track muted and the button shows it pressed, so a click would set the
 * track's own mute from the take's mute (#812, #843). It keeps focus, a press
 * is ignored, and the click stops at the button (#726).
 */
export const TrackMuteButton: React.FC<TrackToggleButtonProps> = ({
  children = DEFAULT_TRACK_CONTROL_TEXT.mute,
  label,
}) => {
  const { name, muted, setMuted, isRecording } = useTrack();
  return (
    <Button
      $variant={muted ? 'danger' : 'outline'}
      aria-pressed={muted}
      aria-disabled={isRecording || undefined}
      aria-label={spokenName(
        label,
        children,
        DEFAULT_TRACK_CONTROL_TEXT.mute,
        name,
        'TrackMuteButton'
      )}
      ref={stopUnavailableClicks}
      onClick={() => setMuted(!muted)}
    >
      {children}
    </Button>
  );
};

/** Solos and unsolos the track. */
export const TrackSoloButton: React.FC<TrackToggleButtonProps> = ({
  children = DEFAULT_TRACK_CONTROL_TEXT.solo,
  label,
}) => {
  const { name, soloed, setSoloed } = useTrack();
  return (
    <Button
      $variant={soloed ? 'info' : 'outline'}
      aria-pressed={soloed}
      aria-label={spokenName(
        label,
        children,
        DEFAULT_TRACK_CONTROL_TEXT.solo,
        name,
        'TrackSoloButton'
      )}
      onClick={() => setSoloed(!soloed)}
    >
      {children}
    </Button>
  );
};

/**
 * One gesture helper for a slider, made once per mount and attached to the
 * input: a drag or a held key is one undo step (#843). Effect cleanup detaches,
 * so StrictMode's second run attaches again.
 */
function useSliderGesture() {
  const [gesture] = useState(createMixerGesture);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = ref.current;
    return input ? gesture.attach(input) : undefined;
  }, [gesture]);
  return { gesture, ref };
}

/** The track's volume, 0 to 1. */
export const TrackVolumeSlider: React.FC<TrackSliderProps> = ({ label, formatValueText }) => {
  const { name, volume, setVolume } = useTrack();
  const { gesture, ref } = useSliderGesture();
  return (
    <SliderWrapper>
      <VolumeDownIcon aria-hidden="true" />
      <Slider
        min="0"
        max="1"
        step="0.01"
        ref={ref}
        value={volume}
        aria-label={spokenName(
          label,
          null,
          DEFAULT_TRACK_CONTROL_TEXT.volume,
          name,
          'TrackVolumeSlider'
        )}
        aria-valuetext={
          appText(formatValueText, volume, 'TrackVolumeSlider', 'formatValueText') ??
          DEFAULT_TRACK_CONTROL_TEXT.formatVolumeText(volume)
        }
        onChange={(e) => setVolume(parseFloat(e.target.value), { gesture: gesture.id })}
      />
      <VolumeUpIcon aria-hidden="true" />
    </SliderWrapper>
  );
};

/**
 * The track's pan, -1 (left) to 1 (right). The `L` and `R` beside it are
 * hidden from assistive technology: the spoken value says the side.
 */
export const TrackPanSlider: React.FC<TrackSliderProps> = ({ label, formatValueText }) => {
  const { name, pan, setPan } = useTrack();
  const { gesture, ref } = useSliderGesture();
  return (
    <SliderWrapper>
      <span aria-hidden="true">L</span>
      <Slider
        min="-1"
        max="1"
        step="0.01"
        ref={ref}
        value={pan}
        aria-label={spokenName(label, null, DEFAULT_TRACK_CONTROL_TEXT.pan, name, 'TrackPanSlider')}
        aria-valuetext={
          appText(formatValueText, pan, 'TrackPanSlider', 'formatValueText') ??
          DEFAULT_TRACK_CONTROL_TEXT.formatPanText(pan)
        }
        onChange={(e) => setPan(parseFloat(e.target.value), { gesture: gesture.id })}
      />
      <span aria-hidden="true">R</span>
    </SliderWrapper>
  );
};

/**
 * The track's menu: how the track is drawn (waveform, spectrogram, both) and
 * its spectrogram settings. Draws nothing without a `<SpectrogramProvider>`
 * and nothing for a MIDI track, which is always a piano roll.
 */
export const TrackMenuButton: React.FC = () => {
  const { renderMode, hasSpectrogram, setRenderMode, openSpectrogramSettings } = useTrack();
  const shared = use(TrackControlsSharedContext);
  if (!shared || !shared.menuAvailable || !hasSpectrogram) return null;
  return (
    <TrackMenu
      items={(onClose) =>
        shared.menuItems({
          renderMode,
          onRenderModeChange: setRenderMode,
          onOpenSettings: openSpectrogramSettings,
          onClose,
        })
      }
    />
  );
};

export interface TrackRemoveButtonProps {
  /** Called with the track's id. Removing the track from your `tracks` is yours to do. */
  onRemove: (trackId: TrackId) => void;
  /**
   * The button's name and tooltip, from the track's name. Default
   * `Remove track Vocals`. A function that throws or returns no string, or
   * an empty or blank one, gives the default.
   */
  label?: (trackName: string) => string;
}

// The primitive is absolutely positioned at its container's top left corner.
// One pixel in, where it sat inside the bordered default panel, so its focus
// ring is over the mark of the selected track.
const REMOVE_ANCHOR_STYLE = {
  position: 'absolute',
  left: 1,
  top: 1,
  zIndex: SELECTED_TRACK_MARK_Z_INDEX + 1,
} as const;

/**
 * A close button at the top left corner of the track's slot. A click calls
 * `onRemove` with the track's id. It selects the track first, as a click on
 * every control of the panel does, so the selection ends with the track. One
 * press of Enter removes one track, however long it is held; the focus then
 * goes to the next track's button (`FocusAfterTrackRemoval`). Unavailable
 * (`aria-disabled`, focus kept) while a take is on the track, which stays
 * until the take is saved.
 */
export const TrackRemoveButton: React.FC<TrackRemoveButtonProps> = ({ onRemove, label }) => {
  const { id, name } = useTrack();
  const hasTake = useTakeTrackIds().has(id);
  const text =
    appText(label, name, 'TrackRemoveButton', 'label') ??
    DEFAULT_TRACK_CONTROL_TEXT.removeTrack(name);
  return (
    <span style={REMOVE_ANCHOR_STYLE}>
      <CloseButton
        aria-label={text}
        title={text}
        aria-disabled={hasTake}
        onClick={(e) => {
          e.stopPropagation();
          onRemove(id);
        }}
      />
    </span>
  );
};

const GRIP_ANCHOR_STYLE = {
  position: 'absolute',
  right: 0,
  top: '50%',
  transform: 'translateY(-50%)',
} as const;

export interface TrackReorderGripProps {
  /** The move-up button's name, from the track's name. Default `Move track up Vocals`. */
  moveUpLabel?: (trackName: string) => string;
  /** The move-down button's name. Default `Move track down Vocals`. */
  moveDownLabel?: (trackName: string) => string;
  /** The grip's name and tooltip. Default `Drag to reorder track Vocals`. */
  dragLabel?: (trackName: string) => string;
}

/**
 * A drag grip with a move-up and a move-down button, at the right edge of the
 * track's slot. Each label function that throws or returns no string, or an
 * empty or blank one, gives its default. The buttons work with no other setup;
 * dragging needs a `DragDropProvider` above the view: `ClipInteractionProvider`,
 * or one of the app's own, with no handler for it. The default panel makes room
 * for it. A click on the grip or a button selects the track, as on every control
 * of the panel, and so does a drag.
 */
export const TrackReorderGrip: React.FC<TrackReorderGripProps> = ({
  moveUpLabel,
  moveDownLabel,
  dragLabel,
}) => {
  const { name, isFirst, isLast, moveUp, moveDown } = useTrack();
  const { handleRef } = useTrackReorderHandle();
  const { touchOptimized } = useClipInteraction();
  return (
    <span data-track-reorder-grip="" style={GRIP_ANCHOR_STYLE}>
      <ReorderRail
        moveUpLabel={
          appText(moveUpLabel, name, 'TrackReorderGrip', 'moveUpLabel') ??
          DEFAULT_TRACK_CONTROL_TEXT.moveTrackUp(name)
        }
        moveDownLabel={
          appText(moveDownLabel, name, 'TrackReorderGrip', 'moveDownLabel') ??
          DEFAULT_TRACK_CONTROL_TEXT.moveTrackDown(name)
        }
        gripLabel={
          appText(dragLabel, name, 'TrackReorderGrip', 'dragLabel') ??
          DEFAULT_TRACK_CONTROL_TEXT.dragToReorder(name)
        }
        gripRef={handleRef as React.Ref<HTMLButtonElement>}
        touchOptimized={touchOptimized}
        onGripClick={(e) => e.stopPropagation()}
        upDisabled={isFirst}
        downDisabled={isLast}
        onMoveUp={(e) => {
          e.stopPropagation();
          moveUp();
        }}
        onMoveDown={(e) => {
          e.stopPropagation();
          moveDown();
        }}
      />
    </span>
  );
};
