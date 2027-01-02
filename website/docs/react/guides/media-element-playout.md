---
sidebar_position: 14
description: 'Single-track playback with HTMLAudioElement, pitch-preserving speed control, and pre-computed peaks'
---

# Media Element Playout

Use `MediaElementProvider` for single-track playback via `HTMLAudioElement`. Audio streams: playback starts without downloading the entire file first, and playback rate changes preserve pitch.

## When to Use

Choose `MediaElementProvider` over `WebAudioProvider` when you need:

- **Large audio files** — streams audio without downloading the entire file first
- **Pre-computed peaks** — use [audiowaveform](https://github.com/bbc/audiowaveform) to generate peaks server-side
- **Playback rate control** — any speed the audio element plays, with pitch preservation
- **Single-track playback** — simpler API, smaller bundle (no Tone.js)

Use `WebAudioProvider` (Tone.js) when you need multi-track mixing, sample-accurate timing, or recording. For audio effects, the MediaElement provider supports bridging into Tone.js — see [Web Audio Routing](#web-audio-routing) below.

## Basic Usage

```tsx
import { useEffect, useState } from 'react';
import {
  WaveformViewOptions,
  PlayPauseButton,
  StopButton,
  AudioPosition,
  loadWaveformData,
} from '@dawcore/react';
import {
  MediaElementProvider,
  MediaElementWaveform,
  PlaybackRateSelect,
  type MediaElementTrackConfig,
} from '@dawcore/react/media-element';

function MyPlayer() {
  const [waveformData, setWaveformData] = useState<MediaElementTrackConfig['waveformData'] | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    loadWaveformData('/peaks/audio.dat', { signal: controller.signal })
      .then(setWaveformData)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(String(err));
      });
    return () => controller.abort();
  }, []);

  if (error) return <div>Could not load the waveform: {error}</div>;
  if (!waveformData) return <div>Loading...</div>;

  return (
    <MediaElementProvider
      track={{
        source: '/audio/track.mp3',
        waveformData,
        name: 'My Track',
      }}
      samplesPerPixel={512}
    >
      <PlaybackControls />
      <WaveformViewOptions waveHeight={100}>
        <MediaElementWaveform />
      </WaveformViewOptions>
    </MediaElementProvider>
  );
}

function PlaybackControls() {
  return (
    <div>
      <PlayPauseButton />
      <StopButton />
      <AudioPosition />
      <PlaybackRateSelect />
    </div>
  );
}
```

`MediaElementProvider` needs the peaks to draw, so the example shows an error when they cannot be loaded. `loadWaveformData` rejects for a response that is not ok (`Failed to fetch <url>: <status>`), and for a request that stops arriving: no response, or no new bytes, for 30 seconds gives an `Error` whose `name` is `'TimeoutError'`. Pass `stallTimeout` (milliseconds, `Infinity` for no limit) to change the time.

The row height, the bar style and the playhead width are not provider props: they are props of [`<WaveformViewOptions>`](/docs/react/api/components#waveformviewoptions), which sets them for every view below it. It may sit above the provider, so one element can style several players on a page. Without it each channel of the row is 100 px tall.

The transport buttons, `AudioPosition`, `TimeFormatSelect`, `SelectionTimeInputs` and `AutomaticScrollCheckbox` are the same components `WebAudioProvider` uses; each reads the nearest provider, so several players on one page each get their own set. `PlaybackRateSelect` works under `MediaElementProvider` only: a `<select>` of speeds (`rates`, default 0.5, 0.75, 1, 1.25, 1.5, 2). See [Playback Controls](./playback-controls.md#which-controls-work-under-which-provider) for the full list.

For custom controls, use the hooks:

```tsx
import { useIsPlaying, usePlaybackControls } from '@dawcore/react';
import { usePlaybackRate } from '@dawcore/react/media-element';

function CustomControls() {
  const { isPlaying, isStarting } = useIsPlaying();
  // A play that waits for the audio is cancelled by a press, as one that runs is paused.
  const pauses = isPlaying || isStarting;
  const { play, pause } = usePlaybackControls();
  const { playbackRate, setPlaybackRate } = usePlaybackRate();

  return (
    <div>
      <button onClick={() => (pauses ? pause() : play())}>{pauses ? 'Pause' : 'Play'}</button>
      <button onClick={() => setPlaybackRate(0.5)} disabled={playbackRate === 0.5}>
        0.5x
      </button>
      <button onClick={() => setPlaybackRate(1)} disabled={playbackRate === 1}>
        1x
      </button>
      <button onClick={() => setPlaybackRate(2)} disabled={playbackRate === 2}>
        2x
      </button>
    </div>
  );
}
```

## Custom Playhead

`<MediaElementWaveform />` is a ready-made composition of the view's parts. To replace the default vertical line with a custom playhead, compose the parts yourself and pass a `renderPlayhead` function to `<WaveformPlayhead>`:

```tsx
import {
  WaveformTimescale,
  WaveformTracks,
  WaveformSelection,
  WaveformPlayhead,
} from '@dawcore/react';
import { MediaElementWaveformRoot } from '@dawcore/react/media-element';
import { PlayheadWithMarker } from '@dawcore/react/ui';

<MediaElementWaveformRoot>
  <WaveformTimescale />
  <WaveformTracks />
  <WaveformSelection />
  <WaveformPlayhead renderPlayhead={PlayheadWithMarker} />
</MediaElementWaveformRoot>;
```

Leave `<WaveformTimescale />` out for a player without a time ruler. With annotations, add `<WaveformAnnotationBoxes />` after the tracks and `<AnnotationList />` below the root: the same two components as under `WebAudioProvider`. The annotations are an annotation store's, passed as the provider's `annotationStore` (make it with `useCreateAnnotationStore`); whether they can be edited is the provider's option (`annotationList={{ editable: true }}`, or `<EditableCheckbox />` from `@dawcore/react/annotations`); see the [Annotations guide](/docs/react/guides/annotations). See [Composing the View](/docs/react/guides/composing-the-view).

`PlayheadWithMarker` adds a triangle marker above the playhead line. You can also write your own — the render function receives `PlayheadProps` (see [API reference](/docs/llm-reference)). The props are the same as under `WebAudioProvider`; read `visualTimeRef.current` to animate (here it is the same ref as `usePlaybackRefs().currentTimeRef`). The playhead is drawn also while a range is highlighted, playing or not.

## Web Audio Routing

Pass an `AudioContext` to enable Web Audio routing. This routes audio through a gain chain (`HTMLAudioElement → MediaElementSourceNode → fadeGain → volumeGain → destination`) enabling fades and effects.

### Fades

Configure fade in/out on the track config. Requires `audioContext`:

```tsx
// Memoized: a new `source`, `waveformData` (by identity) or `name` makes the
// provider create its player again, which stops playback. The two fades are
// compared by value (`duration`, `type`), so new but equal fade objects do not.
const track = useMemo(
  () => ({
    source: '/audio/track.mp3',
    waveformData,
    name: 'My Track',
    fadeIn: { duration: 1.5, type: 'logarithmic' as const },
    fadeOut: { duration: 1.5, type: 'sCurve' as const },
  }),
  [waveformData]
);

<MediaElementProvider track={track} audioContext={audioContext}>
  <MediaElementWaveformRoot>
    <WaveformTracks>
      <WaveformFades />
    </WaveformTracks>
    <WaveformSelection />
    <WaveformPlayhead />
  </MediaElementWaveformRoot>
</MediaElementProvider>;
```

`<WaveformFades />` inside `<WaveformTracks>` draws the curves over the waveform; the fades themselves need `audioContext`. The fade-out ends at the end of the media; a play that starts inside a fade continues it, and fades that together are longer than the media are shortened in proportion. Media with no known end (a stream, or a file with no waveform data whose length has not loaded yet) gets its fade-in and no fade-out. A fade's `duration` is seconds of the media, so at any `playbackRate` it covers the part of the waveform `<WaveformFades />` draws: at a rate of 2 a 1.5 s fade is heard for 0.75 s, and a rate changed during playback keeps the fades on the same part of the media. At a rate of 0 or below (WebKit takes negative rates) the gain holds the fade's value where the media stands. Fade types: `'linear'`, `'logarithmic'`, `'exponential'`, `'sCurve'`. See the [Fades example](/examples/fades) for a comparison of all four curves.

### Tone.js Effects

This section needs Tone.js and `@waveform-playlist/playout` (for `getGlobalAudioContext`), which a MediaElement setup does not install otherwise:

```bash npm2yarn
npm install @waveform-playlist/playout tone
```

Bridge the MediaElement output into a Tone.js effect chain using a `Tone.Gain` node. Pass `getGlobalAudioContext()` to the provider so native nodes and Tone.js nodes share the same audio graph:

```tsx
import { getGlobalAudioContext } from '@waveform-playlist/playout';

// Pass the global AudioContext to the provider:
// <MediaElementProvider audioContext={getGlobalAudioContext()}>

// Inside a child component of MediaElementProvider:
function EffectWiring() {
  const { playoutRef, isReady } = useMediaElementTrack();
  const audioContext = getGlobalAudioContext();

  useEffect(() => {
    const outputNode = playoutRef.current?.outputNode;
    if (!outputNode) return;

    let bridge,
      crusher,
      disposed = false;

    const wireEffect = async () => {
      // Dynamic import avoids AudioWorklet errors on page load.
      // Tone.js must be imported after a user gesture (AudioContext running).
      const Tone = await import('tone');
      if (disposed) return;

      bridge = new Tone.Gain(1);
      crusher = new Tone.BitCrusher({ bits: 4, wet: 1 });

      // Disconnect from default destination
      outputNode.disconnect();

      // Native → native (outputNode → bridge.input is a native GainNode)
      outputNode.connect(bridge.input);

      // Tone → Tone chain (bridge → crusher → destination)
      bridge.chain(crusher, Tone.getDestination());
    };

    // Wait for AudioContext to be running (after user gesture)
    const onStateChange = () => {
      if (audioContext.state === 'running') {
        audioContext.removeEventListener('statechange', onStateChange);
        wireEffect();
      }
    };

    if (audioContext.state === 'running') {
      wireEffect();
    } else {
      audioContext.addEventListener('statechange', onStateChange);
    }

    return () => {
      disposed = true;
      audioContext.removeEventListener('statechange', onStateChange);
      if (bridge) {
        try {
          outputNode.disconnect();
        } catch {
          /* may already be disconnected */
        }
        try {
          outputNode.connect(audioContext.destination);
        } catch {
          /* fallback */
        }
      }
      crusher?.dispose();
      bridge?.dispose();
    };
  }, [playoutRef, audioContext, isReady]);

  return null;
}
```

**Tip:** If you're also using Tone.js for playback (e.g., MIDI/SoundFont), use `getGlobalAudioContext()` to share the same context. Avoid calling `Tone.setContext()` with a context you close on unmount — that replaces Tone's global state and can break other features.

The key insight: `Tone.Gain.input` is a native `GainNode`, so `outputNode.connect(bridge.input)` is a standard Web Audio native-to-native connection. From the bridge onward, Tone.js manages the effect chain. Tone.js must be dynamically imported (`await import('tone')`) after the `AudioContext` is running to avoid AudioWorklet errors on suspended contexts. See the [Media Element example](/examples/media-element) for a working demo.

## Playback Rules

The controls follow the same rules as `WebAudioProvider`'s:

- `stop()`, the audio reaching its end, and a play of an annotation reaching that annotation's end with continuous play off all return the cursor to where playback started; after a cursor move while paused (`seekTo`, a click), `stop()` leaves the cursor where it was moved. `seekTo(0)` rewinds.
- `play(start, duration)` plays a range and stops; the cursor returns to where the range began, as under `WebAudioProvider`. No annotation cuts it short, selected or not.
- Only a play of an annotation ends at an annotation's end, and only with continuous play off: `playAnnotation(annotation)`, which is what a click on a box or a list row calls. Paused and resumed from the cursor (`play()`; the Play button and Space when no range is highlighted, since they play a highlighted range instead), it is still that play and ends at the annotation's end; a play from another position (`play(start)`) is a plain play. A Stop, a `seekTo` or a `setSelection`, during that play or while it is paused, ends the play of the annotation: what plays after it is not cut. Continuous play switched on while it is running takes the end away for the rest of that play, except for an annotation that starts inside the highlighted selection and ends where the selection ends: that is played as the selection and keeps its end.
- New audio (another `source` or `waveformData`) puts the cursor at 0 and clears the selected range (`selectionStart` and `selectionEnd` are 0). A `setSelection` or `seekTo` that a component below the provider calls in its own effect for the new audio is kept. The same audio in a new player (the track renamed, for example) keeps both.
- The selected annotation (`activeAnnotationId`) is not changed by playback, by `stop()` or by the audio ending. The playing one (`playingAnnotationId`) follows the playhead, and the cursor while paused, and is `null` once playback stops. New audio (another `source` or `waveformData`) sets both to `null`, and the selected one becomes `null` when its annotation leaves the store; a player replaced for the same audio (the track renamed, for example) stops playback, keeps the selected one and sets the playing one to `null`; a pause stays a pause, with its playing annotation.
- `play()` called before the player exists is queued and starts when the player arrives. Do not wait for `isReady` before enabling Play.
- If the media fails during playback, or the browser refuses to start playback (no user gesture), `isPlaying` goes back to `false`; a refused play is passed to the provider's `onPlayRefused`, a media error to `onError`.
- With the `audioContext` prop, a play that has to resume the context first asks the browser whether the audio element may play, since a browser leaves the resume of a context pending when there was no user gesture. A play that may not is refused at once, as without an `audioContext`, also after the audio has failed to load. It asks with the sound on, also when the player is muted, so a muted player needs a user gesture here too, unless its `AudioContext` may start without one: a context that has run before, and in WebKit any while the page has the microphone open. WebKit still refuses one muted play that could have started: without a click, more than about 5 seconds after its context was resumed in one and suspended before any audio had run. Let the context run for a moment first. A few cases are not detected, all in WebKit, where the audio element may play and the context may not: `isPlaying` stays `true` with nothing heard. One is a player in a frame from another site, started just after a click in the outer page (by a message, say): let the user press a button in the frame. Another is an `HTMLAudioElement` of your own given to `@waveform-playlist/media-element-playout`, which a click has played before, with a new `AudioContext`: resume that context in a click. The third is a muted player started without a click, more than about 5 seconds after the last one, while the page plays something else or has the microphone open with its track disabled.
- `seekTo(time)` during playback moves playback to `time`, with the fades of that place. A `stop()` while already stopped does not move the cursor.
- `PlayPauseButton` plays a highlighted selection as a range and stops at its end; with no selection it plays from the cursor. There is no loop under this provider.
- `StopButton` is available while playing, while paused and while a play waits to start, and unavailable (`aria-disabled="true"`) while stopped. After Pause the cursor stays at the pause point until Stop, which returns it to where playback started; a cursor move while paused (a click, Rewind, a skip, `seekTo`) moves that point, so Stop then leaves the cursor where it was moved, as under `WebAudioProvider`.
- `<KeyboardShortcuts playback />` gives Space (play/pause), Escape (stop) and 0 (rewind) here, as under `WebAudioProvider`, and its `additionalShortcuts` work; `clipSplitting` and `undo` do nothing, as there are no clips to split and no edit history. `usePlaybackShortcuts()` works here too. The annotation keys belong to `<WaveformAnnotationBoxes />` and `<AnnotationList />` and act while one of them has focus (see [Keyboard](/docs/react/guides/annotations#keyboard)); a boundary key stops an end at the end of the audio.
- A drag on the waveform highlights a range and moves the cursor to its start. During playback nothing happens until the release: a click moves playback there, and a drag selects a range and plays it (with automatic scroll on, a drag is a seek to where it was pressed).
- `duration` is the length from the track's waveform data and is known from the first render. `isReady` (and the `onReady` prop) tell you that the media element has loaded; `onError` tells you that it could not.

## Context Hooks

`MediaElementProvider` publishes what it shares with `WebAudioProvider` through the same hooks, and adds two of its own:

| Hook                     | The component re-renders on                                                                                                                                                                        | Key returns                                                                                                                                                                                                                                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useIsPlaying()`         | play, a play that waits, pause, stop                                                                                                                                                               | `isPlaying`, `isStarting`, `canPlay` (always `true` here)                                                                                                                                                                                                                                                         |
| `useCurrentTime()`       | a play, a seek, a pause, a stop, each move of a leftward selection drag                                                                                                                            | `currentTime` (where the cursor rests; does not advance during playback)                                                                                                                                                                                                                                          |
| `useSelection()`         | each move of a selection drag                                                                                                                                                                      | `selectionStart`, `selectionEnd`                                                                                                                                                                                                                                                                                  |
| `useActiveAnnotation()`  | each annotation boundary during playback; a change of the selected annotation                                                                                                                      | `activeAnnotationId` (the selection), `playingAnnotationId` (the annotation the playhead is in while playing)                                                                                                                                                                                                     |
| `useAnnotations()`       | an annotation edit                                                                                                                                                                                 | `annotations`                                                                                                                                                                                                                                                                                                     |
| `useAnnotationOptions()` | one of the three annotation options changing value (a toggle, or a field of the `annotationList` prop taking a value the option does not have), or `annotationList.shortcuts` changing its content | `editable`, `linkEndpoints`, `continuousPlay`, `shortcuts`                                                                                                                                                                                                                                                        |
| `usePlaybackControls()`  | a new `annotationStore` prop                                                                                                                                                                       | `play`, `pause`, `stop`, `seekTo`, `setSelection`, `setTimeFormat`, `setAutomaticScroll`, `getScrollContainers`, `registerScrollContainer`, `getViewNumber`, `setContinuousPlay`, `setAnnotationsEditable`, `setLinkEndpoints`, `annotationPreview`, `annotationStore`, `setActiveAnnotationId`, `playAnnotation` |
| `usePlaybackRefs()`      | never                                                                                                                                                                                              | `currentTimeRef` (advances during playback), `visualTimeRef` (the same ref here), `registerFrameCallback`, `unregisterFrameCallback`                                                                                                                                                                              |
| `useAudioSettings()`     | a provider prop change                                                                                                                                                                             | `sampleRate` (`mono` is always `false` here)                                                                                                                                                                                                                                                                      |
| `useDisplaySettings()`   | the user changing either setting                                                                                                                                                                   | `timeFormat`, `isAutomaticScroll`                                                                                                                                                                                                                                                                                 |
| `useZoom()`              | a zoom level change                                                                                                                                                                                | `samplesPerPixel` (`canZoomIn` and `canZoomOut` are always `false` here)                                                                                                                                                                                                                                          |
| `useTimelineAxis()`      | a zoom level change; another `musicalTime`                                                                                                                                                         | `pixelAtSeconds`, `secondsAtPixel`, `pixelAtBeat`, `beatAtPixel`: where times and beats are drawn                                                                                                                                                                                                                 |
| `useAnnounce()`          | never (it returns a function that says a message to a screen reader)                                                                                                                               |
| `usePlaybackRate()`      | the speed changing                                                                                                                                                                                 | `playbackRate`, `setPlaybackRate`                                                                                                                                                                                                                                                                                 |
| `useMediaElementTrack()` | the track or the zoom level changing, the player becoming ready                                                                                                                                    | `duration`, `isReady`, `peaksDataArray`, `playoutRef`                                                                                                                                                                                                                                                             |

`usePlaybackRate()` and `useMediaElementTrack()` exist under this provider only. The hooks that only `WebAudioProvider` serves (`useEditorControls()`, `useEngineRefs()`, `useLoop()`, `useTimeline()`, `useMixer()` and the others listed in the [hooks reference](/docs/react/api/hooks#core-context-hooks)) throw here.

**Nested providers:** every hook reads the nearest playlist provider. Inside a `MediaElementProvider` that is itself inside a `WebAudioProvider`, `useIsPlaying()` is the media element's, and `useLoop()` throws ("useLoop needs WebAudioProvider, and the nearest playlist provider here is MediaElementProvider, which does not provide it") instead of reading the outer provider. The same holds the other way round for `usePlaybackRate()` and `useMediaElementTrack()`.

## Live Example

See the [Media Element Playout example](/examples/media-element) for a working demo with playback rate controls and custom playhead. The [Media Element Annotations example](/examples/media-element-annotations) adds annotation boxes and the annotation list to a streamed track.
