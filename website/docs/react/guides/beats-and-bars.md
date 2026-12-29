---
sidebar_position: 12
description: 'Display bar and beat markers and a timeline grid at the tempos and time signatures of the song, and snap clips to them'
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
  <BeatsAndBarsProvider>
    <WaveformEditor />
  </BeatsAndBarsProvider>
</WebAudioProvider>;
```

`<WaveformEditor />` is `<Waveform />` with clip headers and fade curves; both draw the timescale, and neither draws the [timeline grid](#the-timeline-grid). Under a `BeatsAndBarsProvider` the timescale shows bars and beats instead of minutes and seconds. They are those of the song: give the arrangement its [tempo and time signature](#the-tempo-of-the-song). Without any it is 120 bpm in 4/4.

The beats timescale adapts its ticks to the zoom: subdivisions down to 1/32 of a beat when zoomed in, beats, then a tick every few bars when zoomed out, restarting at every bar line. Bars are labelled with their number (thinned when zoomed out so labels never overlap), and beats with `bar.beat` (`2.3`) from 48 pixels a beat (at the [typical tempo](#several-tempos-and-time-signatures) of a song with several), where the label fits. Only the visible part of the timescale is computed and drawn.

A song of [several tempos](#several-tempos-and-time-signatures) has its bars and beats where it plays them.

## The Timeline Grid

`<WaveformGrid />` inside `<WaveformTracks>` draws a grid under the track rows. Under a `BeatsAndBarsProvider` in beats mode it draws a line at every tick of the beats ruler (bar lines in the major colour, beats and subdivisions in the minor one) and a stripe on every other beat, counted from the first beat of each time signature, where a beat is 12 pixels or more and under 512. In a song of several tempos that is measured at the typical one, and a beat that is under 12 pixels wide where it is drawn has no stripe either. The lines fall on the ruler's ticks: both are computed from the same tempos, time signatures and zoom. No ready-made composition draws it, so write the view out:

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
  <BeatsAndBarsProvider>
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

The grid works in time mode too: with `scaleMode="temporal"`, or without a `BeatsAndBarsProvider`, it draws a line at every tick of the time ruler and no stripes. While it is drawn the rows are transparent and the clips solid, so the grid shows in the gaps between clips, and the selected track's row is tinted. Its colours are theme keys ([Theming](/docs/react/guides/theming#the-timeline-grid)), and [Composing the View](/docs/react/guides/composing-the-view#the-parts) has the rest of what it does. `<daw-editor grid>` draws the same grid in the web components.

## The Tempo of the Song

The tempos and time signatures belong to the arrangement. What plays, the timescale, the grid and the snap all go by them, so there is one place to set them:

```tsx
import { useCreateArrangement, useMusicalTime } from '@waveform-playlist/browser/web-audio';

const arrangement = useCreateArrangement(tracks, {
  musicalTime: {
    tempos: [{ beat: 0, bpm: 126 }],
    meters: [{ beat: 0, numerator: 3, denominator: 4 }],
  },
});

// Later
arrangement.setMusicalTime({ ...arrangement.musicalTime, tempos: [{ beat: 0, bpm: 90 }] });
```

`beat` counts quarter notes from 0, in every time signature. An empty list is 120 bpm or 4/4. A tempo is from 1 to 1000 bpm. `setMusicalTime()` throws for a tempo or a time signature that a song cannot have, and for another tempo while something plays or a take is recorded: stop first. The time signatures can change at any time. A MIDI file [can bring its own](/docs/react/guides/midi).

`useMusicalTime(arrangement)` reads them in a component, for a tempo field for example, and renders it again when they change:

```tsx
import type { Arrangement } from '@waveform-playlist/engine';
import { useIsPlaying } from '@waveform-playlist/browser';
import { useMusicalTime } from '@waveform-playlist/browser/web-audio';

function TempoField({ arrangement }: { arrangement: Arrangement }) {
  const { tempos, meters } = useMusicalTime(arrangement);
  const { isPlaying, isStarting } = useIsPlaying();
  return (
    <button
      disabled={isPlaying || isStarting}
      onClick={() => arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 90 }], meters })}
    >
      {tempos[0]?.bpm ?? 120} bpm
    </button>
  );
}
```

Under `MediaElementProvider`, which has no arrangement, give them to the provider: `<MediaElementProvider musicalTime={{ tempos: [{ beat: 0, bpm: 98 }], meters: [] }}>`. They say where the bars of the recording are and change nothing about how it plays. Annotations placed by beats [follow them](/docs/react/guides/annotations#beat-based-annotations-and-the-tempo) too.

A view built from ui-components alone, with neither provider, gives them with `<MusicalTimeContext value={musicalTime}>` (`import { MusicalTimeContext } from '@waveform-playlist/ui-components'`). Keep the object while nothing changes. A value there, or in the `musicalTime` prop, that cannot be a song's is drawn as 120 bpm in 4/4, with a development warning that says what is wrong.

### Several Tempos and Time Signatures

Each list can have several entries. A tempo can also glide to the next one (`interpolation`), and a time signature starts on a bar line of the one before it.

```tsx
const musicalTime = {
  tempos: [
    { beat: 0, bpm: 120 },
    { beat: 16, bpm: 80 }, // from bar 5 on
  ],
  meters: [
    { beat: 0, numerator: 4, denominator: 4 },
    { beat: 32, numerator: 7, denominator: 8 }, // from bar 9 on
  ],
};
```

On a timeline that spaces time evenly, the default, a bar is wider where the song is slower. The timescale chooses which subdivisions it draws once for each time signature, from the song's typical tempo: the middle one of its tempos by size, the faster of two. Where the song is so much faster that two neighbouring lines (beats, or the subdivisions drawn at that zoom) would be under 12 pixels apart, only the bar lines are drawn there, and only every second, fourth, eighth … of those where they too would be. `'smart'` snapping goes to the lines that are drawn; `'beat'` and the other musical values snap everywhere. Each goes to the line that is nearest on the timeline, so also where the tempo changes between two lines a drag never jumps to the farther one.

## Even Time or Even Bars

The timeline spaces time evenly, or bars. With one tempo the two look the same. With several, a bar at a faster tempo is narrower on a timeline of even time; on one of even bars every bar of a time signature is as wide, and a second is wider there. For even bars, give the provider core's `beatsAxis`:

```tsx
import { beatsAxis } from '@waveform-playlist/core';

<WebAudioProvider
  arrangement={arrangement}
  createAdapter={createAdapter}
  timelineAxis={beatsAxis}
  samplesPerPixel={600}
>
  <BeatsAndBarsProvider>
    <WaveformEditor />
  </BeatsAndBarsProvider>
</WebAudioProvider>;
```

`MediaElementProvider` takes the same prop, and spaces the bars of its `musicalTime` evenly. Without the prop, or with core's `timeAxis`, time is even. An app that does not name `beatsAxis` has none of its code in the bundle.

|                                                                                       | Even time                              | Even bars                                                                                                    |
| ------------------------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| As wide everywhere                                                                    | a second                               | a beat (a quarter note)                                                                                      |
| `samplesPerPixel`                                                                     | the samples of a pixel                 | the samples of a pixel at 120 bpm: a beat is `sampleRate / (2 * samplesPerPixel)` pixels wide at every tempo |
| Audio tracks without a `timebase`, at a [tempo change](#audio-that-follows-the-tempo) | stay where they are                    | stay on their beats                                                                                          |
| An audio clip dragged to another tempo                                                | is as wide there                       | is as wide as its sound is long there                                                                        |
| A MIDI clip dragged to another tempo                                                  | is as wide as its beats are long there | is as wide there                                                                                             |

Changing the prop moves nothing and plays nothing differently. `scaleMode` is another choice: it says whether the timescale shows bars or minutes, on either timeline. `<daw-editor timeline-axis="beats">` is the same in the web components.

To place something of your own at a time or a beat, use [`useTimelineAxis()`](/docs/react/api/hooks#usetimelineaxis): `pixelAtSeconds(12.5)`, `pixelAtBeat(16)`. A number computed with `samplesPerPixel` is right only while time is even.

## Provider Props

| Prop        | Type                    | Default   | Description                                                                               |
| ----------- | ----------------------- | --------- | ----------------------------------------------------------------------------------------- |
| `scaleMode` | `'beats' \| 'temporal'` | `'beats'` | Which timescale is drawn: bars and beats, or minutes and seconds as without this provider |

The provider says which timescale is drawn, and nothing else: the tempos are the song's (above) and the snap value is `ClipInteractionProvider`'s `snap` (below).

`useBeatsAndBars()` returns `{ scaleMode, musicalTime }`, for a timescale or a readout of your own. It is always an object: with no `BeatsAndBarsProvider` above, `scaleMode` is `'temporal'`. `musicalTime` is `{ tempos, meters }` of the song, read only. Core's `tempoOf(musicalTime)` converts between beats and seconds, and `songGrid(musicalTime, axis)`, with the `axis` of `useTimelineAxis()`, gives what core's `computeMusicalTicks`, `beatStripeRanges` and `snapSample` take.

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
  <BeatsAndBarsProvider>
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
- **Musical values**: `'bar'`, `'beat'`, the note values `'1/2'`, `'1/4'`, `'1/8'`, `'1/16'`, `'1/32'`, `'1/64'`, `'1/128'`, and the triplets `'1/2T'`, `'1/4T'`, `'1/8T'`, `'1/16T'`, `'1/32T'`, `'1/64T'`. They snap to the beats of the song, whichever timescale is drawn, with or without a `BeatsAndBarsProvider`.
- **Time values**: `'second'`, `'decisecond'`, `'centisecond'`, `'millisecond'` snap to that step, whatever the timescale shows; `'sample'` rounds to the nearest whole sample.

A value that is not a `SnapTo` (a leftover boolean `snap` from plain JavaScript, for one) does not snap, and development builds warn. Each warning is printed once for the page.

The same value snaps a selection drawn on the timeline, a click that seeks and the dragged edge of an annotation. For a view whose clips do not drag, or under `MediaElementProvider`, give it with `<ClipInteractionOptions snap="beat">` around the view (`import { ClipInteractionOptions } from '@waveform-playlist/browser'`).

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

## The Math

The timescale, the grid and the snap compare beats on a grid of 322,560 units to a quarter note (core's `BEAT_UNITS_PER_QUARTER`), whatever audio engine plays. Every note value and triplet is a whole number of units, so grid lines do not drift at any tempo.

For a grid or a snap of your own, `@waveform-playlist/core` exports the pieces:

```tsx
import {
  songGrid, // (musicalTime, axis) => the grid of a song, for the next three
  computeMusicalTicks, // the ticks and labels of the beats ruler in a pixel range
  beatStripeRanges, // the stripes in a pixel range
  snapSample, // (sample, snapTo, grid) => the snapped sample, for any SnapTo value
  tempoOf, // (musicalTime) => beatToSeconds, secondsToBeat, bpmAt
  // At one tempo, in ticks:
  snapSampleToBeats, // (samplePos, { snapTo, bpm, sampleRate, meterEntries, ppqn? }) => the snapped sample
  constantTempo, // (bpm, timeSignature, ppqn = PPQN) => the tempo snapSample converts through
  ticksPerBeat, // (timeSignature, ppqn = PPQN) => ticks per beat
  ticksPerBar, // (timeSignature, ppqn = PPQN) => ticks per bar
  samplesToTicks, // (samples, bpm, sampleRate, ppqn = PPQN) => ticks
  ticksToSamples, // (ticks, bpm, sampleRate, ppqn = PPQN) => samples
  snapToGrid, // (ticks, gridTicks) => nearest grid tick
  PPQN, // 192
} from '@waveform-playlist/core';
```

## Time Signatures

A time signature takes a whole number of beats from 1 to 32 over a note value that is a power of 2 up to 32 (`1`, `2`, `4`, `8`, `16`, `32`), the rule of `@waveform-playlist/core`'s `meterProblem`, which `<daw-editor>` and `@dawcore/transport` use too. Some examples:

| Signature | Beats per bar | Note value | Quarter notes per bar |
| --------- | ------------- | ---------- | --------------------- |
| 4/4       | 4             | Quarter    | 4                     |
| 3/4       | 3             | Quarter    | 3                     |
| 6/8       | 6             | Eighth     | 3                     |
| 2/2       | 2             | Half       | 4                     |
| 5/4       | 5             | Quarter    | 5                     |
| 7/8       | 7             | Eighth     | 3.5                   |

## Audio That Follows the Tempo

A tempo change (`arrangement.setMusicalTime()`) moves MIDI clips, which stay on their beats with their notes and their length. Audio clips stay where they are, and the bar lines move past them, unless the timeline has [even bars](#even-time-or-even-bars). For audio that is to start on its beat at every tempo, such as a drum loop, say so on its track:

```tsx
audioTrack({ src: '/audio/loop.wav', start: 2, timebase: 'beats' });
```

The audio itself is not stretched: only its start moves, and the clip keeps its length in seconds. [What Places a Clip](/docs/framework-agnostic/engine#what-places-a-clip) has the rules.

## Temporal Mode Fallback

Without a `BeatsAndBarsProvider`, or with `scaleMode="temporal"`, the timescale renders in temporal mode (`m:ss`, `h:mm:ss` from an hour, with decimals when zoomed in far enough that its minor step has a fraction of a second). You can also let users switch between modes — see the [Beats & Bars example](/examples/beats-and-bars) for a complete implementation with a mode selector.

## See Also

- [Beats & Bars Example](/examples/beats-and-bars) — Interactive demo with BPM, a tempo change, time signature, snap and grid controls
- [Loading Audio](/docs/react/guides/loading-audio) — Placeholders while audio loads, pre-computed peaks
- [Track Management](/docs/react/guides/track-management) — Drag and trim clips
