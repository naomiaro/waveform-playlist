---
sidebar_position: 2
description: 'Add play, pause, stop, seek, volume, and zoom controls to your Waveform Playlist'
---

# Playback Controls

Waveform Playlist provides both pre-built UI components and hooks for controlling audio playback.

## Button Components

Import and use the built-in button components:

```tsx
import { PlayPauseButton, StopButton, RewindButton, FastForwardButton } from '@dawcore/react';

function Controls() {
  return (
    <div>
      <RewindButton />
      <PlayPauseButton />
      <StopButton />
      <FastForwardButton />
    </div>
  );
}
```

These buttons automatically connect to the playlist context and update their state accordingly. `PlayPauseButton` is one button for Play and Pause: its label names what a press does ("Play" while stopped or paused, "Pause" while playing and while a play waits to start; supply your own words with `playLabel` and `pauseLabel`). Stop is available while playing, while paused, while a play waits to start and while a take is recorded, and unavailable (`aria-disabled="true"`) while stopped. During a take `PlayPauseButton` reads "Pause" and is unavailable, since a take cannot be paused: Stop ends it. Rewind, Fast Forward and the two skip buttons call `seekTo`, which never goes below 0; during playback, playback goes on from the new position. Under `WebAudioProvider` the timeline has no end, so a finite time past the end of the audio is kept (Skip Forward keeps going); under `MediaElementProvider` the position is held at the end of the audio. Fast Forward goes to the end of the audio. These four are unavailable only during a take. Playback under `WebAudioProvider` runs until Stop or Pause, past the end of the audio too.

### Which controls work under which provider

The controls read the nearest playlist provider. The controls that work under either provider are exports of `@dawcore/react`; the others come from the entry of their provider (`@dawcore/react/web-audio`, `@dawcore/react/media-element`), except where the table names another entry.

| Works under                 | Components                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Either provider             | `PlayPauseButton`, `StopButton`, `RewindButton`, `FastForwardButton`, `SkipBackwardButton`, `SkipForwardButton`, `ClearAllButton`, `AudioPosition`, `TimeFormatSelect`, `SelectionTimeInputs`, `AutomaticScrollCheckbox`, `KeyboardShortcuts` (its `clipSplitting` and `undo` act under `WebAudioProvider` only), and, from `@dawcore/react/annotations`, `ContinuousPlayCheckbox`, `LinkEndpointsCheckbox`, `EditableCheckbox` and `DownloadAnnotationsButton` |
| `MediaElementProvider` only | `PlaybackRateSelect`                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `WebAudioProvider` only     | `LoopButton`, `SetLoopRegionButton`, `ZoomInButton`, `ZoomOutButton`, `MasterVolumeControl`, `ExportWavButton` (from `@dawcore/react/tone`; the others from `@dawcore/react/web-audio`)                                                                                                                                                                                                                                                                         |

A control used under a provider that does not serve it throws, for example "useLoop needs WebAudioProvider, and the nearest playlist provider here is MediaElementProvider, which does not provide it".

## Custom Playback Controls

For custom UI, use `usePlaybackControls()` and `useIsPlaying()`. Both work under either provider:

```tsx
import { usePlaybackControls, useIsPlaying } from '@dawcore/react';

function CustomControls() {
  const { play, pause, stop } = usePlaybackControls();
  const { isPlaying, isStarting } = useIsPlaying();
  // A play that waits for the audio is cancelled by a press, as one that runs is paused.
  const pauses = isPlaying || isStarting;

  return (
    <div>
      <button onClick={() => (pauses ? pause() : play())}>{pauses ? 'Pause' : 'Play'}</button>
      <button onClick={stop}>Stop</button>
      <span>Status: {isPlaying ? 'Playing' : 'Stopped'}</span>
    </div>
  );
}
```

### A play without a click

A browser starts audio only after a click or a key press in the page, and WebKit only for about 5 seconds after it, until the playlist's audio has run once. A `play()` from an effect or a timer at another time is refused: `isPlaying` stays `false`, the provider calls `onPlayRefused` with an error named `NotAllowedError`, and the next press of Play plays. Nothing starts later by itself. Use the callback to show that a press is needed:

```tsx
<WebAudioProvider
  arrangement={arrangement}
  createAdapter={createAdapter}
  onPlayRefused={(error) => {
    if (error.name === 'NotAllowedError') setNeedsPress(true);
  }}
>
```

In WebKit `navigator.mediaSession.playbackState` reads `'playing'` after a play that had to start the audio (the first press of Play), and stays so when the sound has stopped: an app that shows the state there sets it itself, from `isPlaying` of `useIsPlaying()`. WebKit puts its own value there some milliseconds after the press and replaces one set in the press itself: set it once the play runs.

An adapter of your own has to ask the browser itself: see [When the browser refuses to start the audio](/docs/framework-agnostic/engine#when-the-browser-refuses-to-start-the-audio), also for the few plays that are refused or missed wrongly.

## Seeking

### Click-to-Seek

By default, clicking on the waveform seeks to that position, and dragging selects a range.

During playback nothing happens until the mouse button is released:

- A click moves playback to the clicked position.
- A drag is highlighted as it is drawn while playback carries on; on release the range becomes the selection and is played from its start to its end (with looping on under `WebAudioProvider`: open-ended from its start).
- With automatic scroll on, no range can be drawn during playback (the waveform moves under the pointer): a press and its release are one seek, to where the press landed. Switch automatic scroll off to select a range while playing.

### Programmatic Seeking

```tsx
import { usePlaybackControls } from '@dawcore/react';

function SeekControls() {
  const { seekTo } = usePlaybackControls();

  return (
    <div>
      <button onClick={() => seekTo(0)}>Go to Start</button>
      <button onClick={() => seekTo(30)}>Go to 0:30</button>
      <button onClick={() => seekTo(60)}>Go to 1:00</button>
    </div>
  );
}
```

## Current Position

### AudioPosition Component

Display the current playback position:

```tsx
import { AudioPosition } from '@dawcore/react';

function PositionDisplay() {
  return <AudioPosition />;
}
// Displays the position only, in the provider's time format
// (default hh:mm:ss.uuu), for example "00:00:08.000"
```

### Programmatic Access

Access the resting cursor position from `useCurrentTime()` and duration from `useTimeline()` (under `MediaElementProvider`, from `useMediaElementTrack()`). `currentTime` changes on a play (to where it starts), a seek, a pause and a stop; it does not advance during playback. For a display that runs during playback, use `<AudioPosition />` or register a frame callback with `usePlaybackRefs()`.

```tsx
import { useCurrentTime } from '@dawcore/react';
import { useTimeline } from '@dawcore/react/web-audio';

function CustomPosition() {
  const { currentTime } = useCurrentTime();
  const { duration } = useTimeline();

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <span>
      {formatTime(currentTime)} / {formatTime(duration)}
    </span>
  );
}
```

## Time Format Selection

Allow users to choose their preferred time format:

```tsx
import { TimeFormatSelect } from '@dawcore/react';

function FormatSelector() {
  return <TimeFormatSelect />;
}
```

Available formats:

- `seconds` - whole seconds: `3726`
- `thousandths` - seconds with three decimals: `3725.500`
- `hh:mm:ss` - `01:02:06`
- `hh:mm:ss.u` - `01:02:05.5`
- `hh:mm:ss.uu` - `01:02:05.50`
- `hh:mm:ss.uuu` - `01:02:05.500`

## Continuous Play

Continuous play is an annotation option, not a loop. Off: playing an annotation stops at that annotation's end. On: playback runs on through the following annotations. For looping see `LoopButton`.

The checkbox is an export of `@dawcore/react/annotations`. It needs a playlist provider above it (either one) and does not need `<AnnotationProvider>`:

```tsx
import { ContinuousPlayCheckbox } from '@dawcore/react/annotations';

function ContinuousPlayControl() {
  return <ContinuousPlayCheckbox />;
}
```

Or control it programmatically:

```tsx
import { useAnnotationOptions, usePlaybackControls } from '@dawcore/react';

function ContinuousPlayToggle() {
  const { continuousPlay } = useAnnotationOptions();
  const { setContinuousPlay } = usePlaybackControls();

  return (
    <label>
      <input
        type="checkbox"
        checked={continuousPlay}
        onChange={(e) => setContinuousPlay(e.target.checked)}
      />
      Continuous Play
    </label>
  );
}
```

## Automatic Scroll

Keep the playhead visible during playback. While it is on, a drag on the waveform during playback does not select a range (see [Click-to-Seek](#click-to-seek)). The view stops following playback while you hold a clip's trim handle or an annotation's edge, or edit a clip with a held key, and follows it again when you let go:

```tsx
import { AutomaticScrollCheckbox } from '@dawcore/react';

function ScrollControl() {
  return <AutomaticScrollCheckbox />;
}
```

## Playback Speed

`MediaElementProvider` only. `PlaybackRateSelect` is a dropdown of speeds that reads and sets the provider's playback rate:

```tsx
import { PlaybackRateSelect } from '@dawcore/react/media-element';

function SpeedControl() {
  return <PlaybackRateSelect />;
}

// Or choose the speeds to offer:
<PlaybackRateSelect rates={[0.75, 1, 1.5]} />;
```

Without `rates` it offers 0.5, 0.75, 1, 1.25, 1.5 and 2. For a custom control, read `usePlaybackRate()`:

```tsx
import { usePlaybackRate } from '@dawcore/react/media-element';

function SpeedButtons() {
  const { playbackRate, setPlaybackRate } = usePlaybackRate();
  // the audio element decides which rates play; a refused one keeps the current speed
  return <button onClick={() => setPlaybackRate(1.5)}>{playbackRate}×</button>;
}
```

## Loop Playback

`WebAudioProvider` only; there is no loop under `MediaElementProvider`.

Waveform Playlist uses an Audacity-style loop system with a separate loop region from the selection. This allows you to:

- Define a loop region independently from your playback selection
- Start playback before the loop region - it will loop when the cursor enters and reaches the end of the region
- Toggle looping on/off without losing the loop region
- Create and adjust loop regions visually in the timescale area

The loop region is displayed only in the timescale (ruler) area, keeping the tracks area clean for waveform visualization and selection.

### Two-Button Workflow

1. **SetLoopRegionButton** - Creates a loop region from the current selection (or clears it)
2. **LoopButton** - Enables/disables the looping behavior

```tsx
import { SetLoopRegionButton, LoopButton } from '@dawcore/react/web-audio';

function LoopControls() {
  return (
    <div>
      <SetLoopRegionButton />
      <LoopButton />
    </div>
  );
}
```

### SetLoopRegionButton

Creates a loop region from the current selection.

```tsx
<SetLoopRegionButton />
```

**Behavior:**

- Unavailable (`aria-disabled="true"`) when no selection exists and no loop region is set
- Shows "Set Loop" when no loop region exists
- Shows "Clear Loop" when a loop region is set
- Click to set loop region from selection, or clear existing loop region

### LoopButton

Toggles the looping behavior.

```tsx
<LoopButton />
```

**Behavior:**

- A toggle: `aria-pressed` is `true` while looping is on, and the button is filled then and outlined while it is off. Its label, "Loop", does not change; `children` replace it
- If no loop region exists when enabling, creates a default loop region (first 10s or 25% of duration)
- When enabled, playback loops when the cursor enters and reaches the end of the loop region

### Programmatic Control

```tsx
import { useSelection } from '@dawcore/react';
import { useLoop, useEditorControls } from '@dawcore/react/web-audio';

function CustomLoopControls() {
  const { isLoopEnabled, loopStart, loopEnd } = useLoop();
  const { selectionStart, selectionEnd } = useSelection();
  const { setLoopEnabled, setLoopRegionFromSelection, clearLoopRegion } = useEditorControls();

  const hasSelection = selectionStart !== selectionEnd && selectionEnd > selectionStart;
  const hasLoopRegion = loopStart !== loopEnd && loopEnd > loopStart;

  return (
    <div>
      <button
        onClick={hasLoopRegion ? clearLoopRegion : setLoopRegionFromSelection}
        disabled={!hasSelection && !hasLoopRegion}
      >
        {hasLoopRegion ? 'Clear Loop' : 'Set Loop'}
      </button>
      <button
        aria-pressed={isLoopEnabled}
        style={{ fontWeight: isLoopEnabled ? 'bold' : 'normal' }}
        onClick={() => setLoopEnabled(!isLoopEnabled)}
        disabled={!hasLoopRegion}
      >
        Loop
      </button>
    </div>
  );
}
```

### Complete Loop Example

```tsx
import { PlayPauseButton, StopButton, SelectionTimeInputs } from '@dawcore/react';
import {
  WebAudioProvider,
  Waveform,
  SetLoopRegionButton,
  LoopButton,
  useCreateArrangement,
} from '@dawcore/react/web-audio';
import { useToneAdapter } from '@dawcore/react/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';

function LoopExample() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/track.mp3', name: 'Track' }),
  ]);

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
        <PlayPauseButton />
        <StopButton />
        <SetLoopRegionButton />
        <LoopButton />
      </div>
      <SelectionTimeInputs />
      <Waveform />
    </WebAudioProvider>
  );
}
```

**Workflow:**

1. Click and drag on the waveform to create a selection
2. Click "Set Loop" to create a loop region from the selection (or, with looping on, drag in the timescale)
3. Click "Loop" to enable looping
4. Press Play - when the cursor reaches the loop region, it will loop

**Selection + Loop Interaction:**

- With a selection and **no loop**: Play starts at selection start and stops at selection end
- With a selection and **loop enabled**: Play starts at selection start and continues, looping when it reaches the loop region

## Selection Playback

Play only the selected region:

```tsx
import { useSelection, usePlaybackControls } from '@dawcore/react';

function PlaySelection() {
  const { selectionStart, selectionEnd } = useSelection();
  const { play } = usePlaybackControls();

  const playSelectedRegion = () => {
    if (selectionStart !== selectionEnd) {
      play(selectionStart, selectionEnd - selectionStart);
    }
  };

  return (
    <button onClick={playSelectedRegion} disabled={selectionStart === selectionEnd}>
      Play Selection
    </button>
  );
}
```

## Master Volume

Control the overall output volume:

```tsx
import { MasterVolumeControl } from '@dawcore/react/web-audio';

function VolumeControl() {
  return <MasterVolumeControl />;
}
```

Or with a custom UI:

```tsx
import { useMixer, useEditorControls } from '@dawcore/react/web-audio';

function CustomVolumeSlider() {
  const { masterVolume } = useMixer();
  const { setMasterVolume } = useEditorControls();

  return (
    <input
      type="range"
      min="0"
      max="1"
      step="0.01"
      value={masterVolume}
      onChange={(e) => setMasterVolume(parseFloat(e.target.value))}
    />
  );
}
```

A range input of your own also needs two lines for touch screens, or a scroll that starts on it changes its value: see [Touch](/docs/react/guides/track-management#a-panel-of-your-own-with-usetrack).

## Keyboard Shortcuts

`<KeyboardShortcuts>` works under either provider. Under `MediaElementProvider` the playback keys and `additionalShortcuts` work; `clipSplitting` and `undo` do nothing there (no clips to split, no edit history).

Waveform Playlist supports common keyboard shortcuts:

| Key              | Action                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Space            | Play/Pause toggle. Starts playback exactly as the Play button does: the highlighted selection if there is one (and looping is off), otherwise from the cursor. If the cursor is inside the selection (playback was paused there, for example), both resume from the cursor and stop at the selection's end; Stop, or the selection finishing, returns the cursor to the selection's start |
| Escape           | Stop. During a drag it only cancels the drag (see below). With focus in the annotation boxes or the annotation list: while playing it stops and the selected annotation stays selected; not playing, with an annotation selected, it deselects the annotation instead.                                                                                                                    |
| 0                | Rewind to start                                                                                                                                                                                                                                                                                                                                                                           |
| S                | Split the clip at the playhead on the selected track (`clipSplitting`)                                                                                                                                                                                                                                                                                                                    |
| Cmd/Ctrl+Z       | Undo (`undo`). Does nothing while a clip or track drag is in progress.                                                                                                                                                                                                                                                                                                                    |
| Cmd/Ctrl+Shift+Z | Redo (`undo`). Does nothing while a clip or track drag is in progress.                                                                                                                                                                                                                                                                                                                    |

Space, Escape and 0 come with `playback`; S and the undo keys with the props named in the table. Space, Escape, 0 and S do not run with Ctrl, Cmd or Alt held: Cmd+S, Ctrl+0 or Alt+Space stay the browser's. Space and S also do nothing with Shift; Escape still stops with Shift held. Undo and redo are exactly Ctrl+Z / Cmd+Z (redo with Shift).

Another key for a built-in action goes in `playbackShortcuts`, `splittingShortcuts` or `undoShortcuts`, one binding per action (the annotation keys are remapped with the provider's `annotationList.shortcuts`): `<KeyboardShortcuts playback playbackShortcuts={{ playPause: { key: 'p' } }} />` plays on P and no longer on Space. An `undoShortcuts` binding that names neither Ctrl nor Cmd runs with either (and redo with Shift).

A key press runs one action, the first match in this order: your shortcuts, playback, splitting, undo. The keys of a focused [clip](./editing-clips.md#keyboard) are not here: they act only while a clip has the focus. Nor are the annotation keys: they belong to `<WaveformAnnotationBoxes />` and `<AnnotationList />` and act only while focus is in one of them. While `<KeyboardShortcuts>` is mounted, your shortcuts and (with `playback`) Stop while playing or recording go before both.

With several providers on a page, the shortcuts of each act on the whole window, but they go before the annotation keys of their own provider only. While one editor plays and focus is on a selected annotation of another, Escape deselects that annotation and the playing editor goes on; the next Escape stops it.

Your own shortcuts go in `additionalShortcuts`. A shortcut runs only on its exact Ctrl, Cmd (`metaKey`) and Alt state: one that names none of them is the key alone, so `{ key: 's' }` does not run on Cmd+S. Shift is the exception: left unset it matches with or without Shift, because Shift changes the key itself (`?`, `{`); `shiftKey: true` and `shiftKey: false` are exact. They are matched before every built-in key, the keys of a focused annotation box or list row of the same provider included, so one on the same combination runs in its place: `{ key: ' ', action: myToggle }` replaces the built-in Space. The annotation keys are listed in the [Annotations guide](./annotations.md#keyboard).

### Shortcuts during a drag

While a clip is being moved or trimmed, or a track is being dragged to a new position, undo and redo do nothing: the keys, and `useEditorControls().undo()` / `redo()` called by the app. The drag does not change `useUndoRedo().canUndo` / `canRedo`: an Undo button stays enabled, and pressing it does nothing. An undo that brings back another tempo waits until nothing plays or records; until then `canUndo` is `false`. Escape cancels the drag (a clip, a trim, a track or an annotation edge goes back to where it was) and does nothing else: playback goes on and the selected annotation stays selected. A second Escape stops playback as usual. A call to the arrangement's own `undo()` (`useArrangement().undo()`, or an `Arrangement` the app holds) is not stopped during a drag. An Escape that your own code calls `preventDefault()` on before the library's `window` listener runs fires no shortcut either (see the [upgrade guide](../upgrading.md#undo-and-escape-during-a-drag)).

A zoom cancels a drag of a clip or a trim handle as Escape does: nothing is stored, and there is no undo step. This holds for `useEditorControls().zoomIn()` / `zoomOut()` called by your app too, for example when it fits the timeline to a window that is resized. A dragged [annotation edge](annotations.md#changes-during-an-edge-drag) goes back in the same way, and when annotation editing is switched off. A track that is being dragged is not affected.

### Shortcuts and focused controls

A shortcut does not fire for a key that the focused control uses itself:

- Text fields, sliders, checkboxes and every other `<input>`, `<textarea>`, `<select>` dropdowns and `contenteditable` elements keep every key.
- `Escape` closes an open modal dialog (`<dialog>` opened with `showModal()`, or an `aria-modal="true"` container) and does not also stop playback, wherever focus is.
- `Space` and `Enter` go to a focused `<button>` or `<summary>`, and `Enter` to a focused link.

Nor does one fire for a key that belongs to an input method (Japanese, Chinese, Korean and others) while it is composing text.

While a text field, slider, checkbox or dropdown has focus, no shortcut fires at all, including undo and split.

How the control got focus makes no difference. A control you clicked still has focus, so it behaves as it would on any other page: after clicking Mute, `Space` toggles Mute again; after picking a value from a dropdown, `Space` opens the dropdown. `Space` is play/pause when focus is not on a control. Click an empty part of the page, or press `Tab`, to move focus off one.

The built-in buttons keep focus when you click them. `PlayPauseButton` is unavailable only before the first ready under `WebAudioProvider` (`useIsPlaying().canPlay`), so after a click `Space` presses it again, which toggles playback. A built-in button that is unavailable for now (Stop while stopped, Zoom In at its limit) has `aria-disabled="true"` instead of `disabled`: it keeps focus and ignores the press, and `Space` and `Enter` on it go to the shortcuts, so after clicking Stop, `Space` plays.

Elements that are only given a role (`<div role="button">`) are not covered: a shortcut still fires while one has focus.

This applies to every shortcut handled through `useKeyboardShortcuts` / `<KeyboardShortcuts>`, including `additionalShortcuts`, and looks through shadow DOM.

## Complete Example

```tsx
import {
  PlayPauseButton,
  StopButton,
  RewindButton,
  FastForwardButton,
  AudioPosition,
  TimeFormatSelect,
  AutomaticScrollCheckbox,
} from '@dawcore/react';
import {
  WebAudioProvider,
  Waveform,
  SetLoopRegionButton,
  LoopButton,
  MasterVolumeControl,
  useCreateArrangement,
} from '@dawcore/react/web-audio';
import { useToneAdapter } from '@dawcore/react/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';

function FullPlaybackExample() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/track.mp3', name: 'Track' }),
  ]);

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      <div style={{ display: 'flex', gap: '1rem', padding: '1rem' }}>
        <RewindButton />
        <PlayPauseButton />
        <StopButton />
        <FastForwardButton />
        <SetLoopRegionButton />
        <LoopButton />
        <MasterVolumeControl />
        <TimeFormatSelect />
        <AudioPosition />
        <AutomaticScrollCheckbox />
      </div>
      <Waveform />
    </WebAudioProvider>
  );
}
```

## Next Steps

- [Screen Reader Announcements](/docs/react/guides/screen-readers) - What is said on a pause, a stop, an edit and an undo
- [Track Management](/docs/react/guides/track-management) - Control individual tracks
- [Audio Effects](/docs/react/guides/effects) - Add effects to playback
