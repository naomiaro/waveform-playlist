---
sidebar_position: 12
description: 'Display bar and beat markers and a timeline grid, configure BPM and time signatures, and snap clips to a musical grid'
---

# Beats & Bars

Waveform Playlist can display a musical timescale with bar and beat markers instead of the default time-based scale. Clips, selections and seeking clicks can snap to the bar, beat or note grid.

## Setup

Wrap your playlist content with `BeatsAndBarsProvider` from `@waveform-playlist/ui-components`:

```tsx
import { WebAudioProvider, WaveformEditor } from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { BeatsAndBarsProvider } from '@waveform-playlist/ui-components';

const createAdapter = useToneAdapter();
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  <BeatsAndBarsProvider bpm={120} timeSignature={[4, 4]}>
    <WaveformEditor />
  </BeatsAndBarsProvider>
</WebAudioProvider>;
```

`<WaveformEditor />` is `<Waveform />` with clip headers and fade curves; both draw the timescale, and neither draws the [timeline grid](#the-timeline-grid). When `BeatsAndBarsProvider` is present, the timescale automatically switches from temporal (minutes:seconds) to bar and beat markers.

The beats timescale adapts its ticks to the zoom: subdivisions down to 1/32 of a beat when zoomed in, beats, then a tick every few bars when zoomed out, restarting at every bar line. Bars are labelled with their number (thinned when zoomed out so labels never overlap), and beats with `bar.beat` (`2.3`) from 48 pixels a beat, where the label fits. Only the visible part of the timescale is computed and drawn.

## The Timeline Grid

`<WaveformGrid />` inside `<WaveformTracks>` draws a grid under the track rows. Under a `BeatsAndBarsProvider` in beats mode it draws a line at every tick of the beats ruler (bar lines in the major colour, beats and subdivisions in the minor one) and a stripe on every other beat, counted from the first beat of the timeline, where a beat is 12 pixels or more and under 512. The lines fall on the ruler's ticks: both are computed from the same tempo, meter and zoom. No ready-made composition draws it, so write the view out:

```tsx
import {
  WaveformTimescale,
  WaveformTracks,
  WaveformClipHeaders,
  WaveformGrid,
  WaveformSelection,
  WaveformPlayhead,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  WaveformRoot,
  WaveformTrackControls,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { BeatsAndBarsProvider } from '@waveform-playlist/ui-components';

const createAdapter = useToneAdapter();
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  <BeatsAndBarsProvider bpm={120} timeSignature={[4, 4]}>
    <WaveformRoot>
      <WaveformTimescale />
      <WaveformTrackControls />
      <WaveformTracks>
        <WaveformClipHeaders />
        <WaveformGrid />
      </WaveformTracks>
      <WaveformSelection />
      <WaveformPlayhead />
    </WaveformRoot>
  </BeatsAndBarsProvider>
</WebAudioProvider>;
```

The grid works in time mode too: with `scaleMode="temporal"`, or without a `BeatsAndBarsProvider`, it draws a line at every tick of the time ruler and no stripes. While the provider has no tempo (a refused `bpm` or `timeSignature`, below) it draws nothing and the rows keep their own background. While it is drawn the rows are transparent and the clips solid, so the grid shows in the gaps between clips, and the selected track's row is tinted. Its colours are theme keys ([Theming](/docs/react/guides/theming#the-timeline-grid)), and [Composing the View](/docs/react/guides/composing-the-view#the-parts) has the rest of what it does. `<daw-editor grid>` draws the same grid in the web components.

## Provider Props

| Prop            | Type                    | Default   | Description                                                                                                             |
| --------------- | ----------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------- |
| `bpm`           | `number`                | —         | Beats per minute: a finite number above 0                                                                               |
| `timeSignature` | `[number, number]`      | —         | Time signature as `[beats, noteValue]`, e.g., `[4, 4]`: see [Time Signatures](#time-signatures) for the values it takes |
| `scaleMode`     | `'beats' \| 'temporal'` | `'beats'` | Which timescale is drawn. In `'temporal'` mode the tempo stays available, so a musical snap value still snaps to beats  |

The provider holds the tempo and the meter, not the snap: the snap value is `ClipInteractionProvider`'s `snap` (below).

A `bpm` or `timeSignature` the rules refuse (`0`, `NaN`, `[4, 0]`, `[1.5, 4]`) is **no tempo**: the beats timescale draws no ticks, a musical snap value (`'beat'`, `'1/16'` …) and `'smart'` in beats mode do not snap, and a development warning says which prop. Time snap values and `'smart'` in temporal mode still snap. The provider keeps no copy of an earlier valid value: what you pass is what it has.

`useBeatsAndBars()` reads the provider (`null` without one): `bpm`, `timeSignature` and `scaleMode` as passed, the derived `ticksPerBeat` and `ticksPerBar`, and `hasTempo`, `false` for no tempo. A timescale or grid of your own checks `hasTempo` before it draws beats.

## Snap-to-Grid

Wrap the view with `ClipInteractionProvider` to enable drag/move/trim, and give it a `snap` value to snap clip moves and trims:

```tsx
import {
  WebAudioProvider,
  WaveformEditor,
  ClipInteractionProvider,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { BeatsAndBarsProvider } from '@waveform-playlist/ui-components';

const createAdapter = useToneAdapter();
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  <BeatsAndBarsProvider bpm={120} timeSignature={[4, 4]}>
    <ClipInteractionProvider snap="beat">
      <WaveformEditor />
    </ClipInteractionProvider>
  </BeatsAndBarsProvider>
</WebAudioProvider>;
```

`ClipInteractionProvider` handles all the drag sensors, collision detection, snap modifiers, and drag handlers internally. Clips inside a `ClipInteractionProvider` can be dragged and trimmed; `Waveform` needs no prop for it.

`snap` takes a value of core's `SnapTo` (the list is `SNAP_TO_VALUES`, in the order a "Snap" menu shows them), and the value alone decides what a drag snaps to:

- **`'off'`**: no snap.
- **`'smart'`**: the smallest step the timescale on screen draws at the current zoom, landing exactly on its ticks. With the time timescale (no `BeatsAndBarsProvider`, or `scaleMode="temporal"`) that is a time step (at 48000 Hz, half a second at 256 or 512 samples per pixel, a second at 1024, five seconds from 2048 to 8192), never under one sample: zoomed in further, the timescale and the snap keep the finest step of one sample or more. With the beats timescale it is the step that timescale draws: a subdivision of a beat, a beat, or a group of beats or of bars when zoomed out. Where the timescale draws no step, there is no snap.
- **Musical values**: `'bar'`, `'beat'`, the note values `'1/2'`, `'1/4'`, `'1/8'`, `'1/16'`, `'1/32'`, `'1/64'`, `'1/128'`, and the triplets `'1/2T'`, `'1/4T'`, `'1/8T'`, `'1/16T'`, `'1/32T'`, `'1/64T'`. They snap to the grid of the `BeatsAndBarsProvider`'s tempo and meter, in either `scaleMode`. Without a `BeatsAndBarsProvider` there is no tempo: a musical value does not snap, and development builds warn. The `BeatsAndBarsProvider` goes above the `ClipInteractionProvider`: one below it gives the snap no tempo.
- **Time values**: `'second'`, `'decisecond'`, `'centisecond'`, `'millisecond'` snap to that step, whatever the timescale shows; `'sample'` rounds to the nearest whole sample.

A value that is not a `SnapTo` (a leftover boolean `snap` from plain JavaScript, for one) does not snap, and development builds warn. Each warning is printed once for the page.

The same value snaps a selection drawn on the timeline, a click that seeks and the dragged edge of an annotation. A musical value counts the beats of the `BeatsAndBarsProvider`'s `bpm`, except for an edge in a [beat-based annotation list](/docs/react/guides/annotations#editing-a-beat-based-list), which goes to the beats of the song: give the provider the [song's tempo](#the-tempo-of-the-song), or the two differ. With several tempos in the song they differ after the first change. For a view whose clips do not drag, or under `MediaElementProvider`, give it with `<ClipInteractionOptions snap="beat">` around the view (`import { ClipInteractionOptions } from '@waveform-playlist/browser'`).

`snap` can also be a function, your own snap for all of these: it gets an absolute timeline position in samples and returns the snapped one; keep the function's identity stable (`useCallback`, `useMemo`). Left out, `snap` is inherited from a `ClipInteractionOptions` or `ClipInteractionProvider` above (`'off'` at the top), so a nested provider that must not snap says `snap="off"`.

```tsx
import { snapSampleToStep } from '@waveform-playlist/core';

// Snap to fifths of a second at any zoom
const snap = useCallback(
  (samplePos: number) => snapSampleToStep(samplePos, { num: 1, den: 5 }, sampleRate),
  [sampleRate]
);

<ClipInteractionProvider snap={snap}>
  <WaveformEditor />
</ClipInteractionProvider>;
```

| Prop             | Type                     | Default                       | Description                                                                                             |
| ---------------- | ------------------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------- |
| `snap`           | `SnapTo \| SnapFunction` | inherited, `'off'` at the top | A `SnapTo` value (above), or a function: your own snap                                                  |
| `touchOptimized` | `boolean`                | inherited, `false` at the top | 250ms delay activation for touch input, until which a swipe scrolls, and wider (24px) clip trim handles |

:::info Advanced: Manual DragDropProvider Setup

For full control over drag sensors, modifiers, and handlers, you can bypass `ClipInteractionProvider` and configure `DragDropProvider` directly with `useClipDragHandlers`, `useDragSensors`, `ClipCollisionModifier`, and `SnapToGridModifier`; `useSnapFunction(snap)` gives the same snap function `ClipInteractionProvider` builds for a value. See [Custom Drag Setup](/docs/react/guides/custom-drag-setup), and the [LLM API Reference](/docs/llm-reference) for the complete hook and modifier signatures.

:::

The snap applies to the clip's **absolute position**, not the drag delta. This means an off-grid clip will snap to the nearest grid line, not stay at its original offset.

## PPQN (Pulses Per Quarter Note)

The timescale, the grid and the snap of the React view count **192 ticks to a quarter note** (192 PPQN), whatever audio engine plays. Clips, annotations and the tempos of the song hold no ticks: their places are in seconds or in beats (quarter notes). Every musical snap value is a whole number of ticks at 192 PPQN, so its grid lines do not drift with non-integer beat durations. The snap converts a position to ticks without rounding it to a whole tick first, so it always lands on the nearer line.

The core math utilities are available from `@waveform-playlist/core`:

```tsx
import {
  ticksPerBeat, // (timeSignature, ppqn = PPQN) => ticks per beat
  ticksPerBar, // (timeSignature, ppqn = PPQN) => ticks per bar
  samplesToTicks, // (samples, bpm, sampleRate, ppqn = PPQN) => ticks
  ticksToSamples, // (ticks, bpm, sampleRate, ppqn = PPQN) => samples
  snapToGrid, // (ticks, gridTicks) => nearest grid tick
  snapSampleToBeats, // (samplePos, { snapTo, bpm, sampleRate, meterEntries, ppqn? }) => the snapped sample
  snapSample, // (sample, snapTo, grid) => the snapped sample, for any SnapTo value
  constantTempo, // (bpm, timeSignature, ppqn = PPQN) => the tempo snapSample converts through
  PPQN, // 192
} from '@waveform-playlist/core';
```

### Why integer ticks?

Millisecond-based modular arithmetic breaks with non-integer beat durations. For example, at 119 BPM a beat is ~504.2 ms — checking `counter % 504.2 === 0` fails due to floating-point precision. Integer tick space (192 ticks per beat) eliminates this entirely.

## Time Signatures

A time signature takes a whole number of beats from 1 to 32 over a note value that is a power of 2 up to 32 (`1`, `2`, `4`, `8`, `16`, `32`), the rule of `@waveform-playlist/core`'s `meterProblem`, which `<daw-editor>` and `@dawcore/transport` use too. Some examples:

| Signature | Beats per bar | Note value | Ticks per bar |
| --------- | ------------- | ---------- | ------------- |
| 4/4       | 4             | Quarter    | 768           |
| 3/4       | 3             | Quarter    | 576           |
| 6/8       | 6             | Eighth     | 576           |
| 2/2       | 2             | Half       | 768           |
| 5/4       | 5             | Quarter    | 960           |
| 7/8       | 7             | Eighth     | 672           |

## Dynamic BPM and Time Signature

The provider props are reactive — changing `bpm` or `timeSignature` re-renders the timescale and updates the snap grid:

```tsx
const [bpm, setBpm] = useState(120);
const [timeSig, setTimeSig] = useState<[number, number]>([4, 4]);

<BeatsAndBarsProvider bpm={bpm} timeSignature={timeSig}>
  <input type="number" value={bpm} onChange={(e) => setBpm(Number(e.target.value))} />
  {/* The bar and beat lines move as the BPM changes; the waveforms stay where they are.
      An empty input gives 0, which is no tempo until a valid BPM is typed. */}
</BeatsAndBarsProvider>;
```

## The Tempo of the Song

`bpm` and `timeSignature` say what the timescale and the snap draw. What plays goes by the tempos of the arrangement, which MIDI clips follow. `useMusicalTime(arrangement)` reads those, so that the two agree whoever set them (your app, or a MIDI file that brought its own):

```tsx
import { useMusicalTime } from '@waveform-playlist/browser/web-audio';

const { tempos, meters } = useMusicalTime(arrangement);
const meter = meters[0];

<BeatsAndBarsProvider
  bpm={tempos[0]?.bpm ?? 120}
  timeSignature={meter ? [meter.numerator, meter.denominator] : [4, 4]}
>
  <WaveformEditor />
</BeatsAndBarsProvider>;
```

The provider takes one tempo and one time signature, so its bars are those of the song up to the first change.

## Audio That Follows the Tempo

A tempo change (`arrangement.setMusicalTime()`) moves MIDI clips, which stay on their beats with their notes and their length. Audio clips stay where they are, and the bar lines move past them. For audio that is to start on its beat at every tempo, such as a drum loop, say so on its track:

```tsx
audioTrack({ src: '/audio/loop.wav', start: 2, timebase: 'beats' });
```

The audio itself is not stretched: only its start moves, and the clip keeps its length in seconds. [What Places a Clip](/docs/framework-agnostic/engine#what-places-a-clip) has the rules.

## Temporal Mode Fallback

The `SmartScale` component (used internally by `Waveform`) checks for `BeatsAndBarsProvider`. Without it, or with `scaleMode="temporal"`, the timescale renders in temporal mode (`m:ss`, `h:mm:ss` from an hour, with decimals when zoomed in far enough that its minor step has a fraction of a second). You can also let users switch between modes — see the [Beats & Bars example](/examples/beats-and-bars) for a complete implementation with a mode selector.

## See Also

- [Beats & Bars Example](/examples/beats-and-bars) — Interactive demo with BPM, time signature, snap and grid controls
- [Loading Audio](/docs/react/guides/loading-audio) — Placeholders while audio loads, pre-computed peaks
- [Track Management](/docs/react/guides/track-management) — Drag and trim clips
