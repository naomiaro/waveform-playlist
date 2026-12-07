---
sidebar_position: 12
description: "Display bar and beat markers, configure BPM and time signatures, and snap clips to a musical grid"
---

# Beats & Bars

Waveform Playlist can display a musical timescale with bar and beat markers instead of the default time-based scale. Clips can snap to the beat or bar grid when dragged.

## Setup

Wrap your playlist content with `BeatsAndBarsProvider` from `@waveform-playlist/ui-components`:

```tsx
import { WebAudioProvider, WaveformEditor } from '@waveform-playlist/browser';
import { BeatsAndBarsProvider } from '@waveform-playlist/ui-components';

<WebAudioProvider arrangement={arrangement}>
  <BeatsAndBarsProvider bpm={120} timeSignature={[4, 4]} snapTo="beat">
    <WaveformEditor />
  </BeatsAndBarsProvider>
</WebAudioProvider>
```

`<WaveformEditor />` is `<Waveform />` with clip headers and fade curves; both draw the timescale. When `BeatsAndBarsProvider` is present, the timescale automatically switches from temporal (minutes:seconds) to bar and beat markers.

The beats timescale adapts its ticks to the zoom: subdivisions down to 1/32 of a beat when zoomed in, beats, then a tick every few bars when zoomed out, restarting at every bar line. Bars are labelled with their number (thinned when zoomed out so labels never overlap), and beats with `bar.beat` (`2.3`) from 48 pixels a beat, where the label fits. Only the visible part of the timescale is computed and drawn.

## Provider Props

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `bpm` | `number` | — | Beats per minute |
| `timeSignature` | `[number, number]` | — | Time signature as `[beats, noteValue]`, e.g., `[4, 4]` |
| `snapTo` | `'bar' \| 'beat' \| 'off'` (type `BeatsAndBarsSnapTo`) | — | Grid resolution for snap-to-grid. Required |
| `scaleMode` | `'beats' \| 'temporal'` | `'beats'` | Which timescale is drawn |

## Snap-to-Grid

Wrap the view with `ClipInteractionProvider` to enable drag/move/trim with snap-to-grid. Set `snap` to enable snapping — it detects beats mode from `BeatsAndBarsProvider` context:

```tsx
import { WebAudioProvider, WaveformEditor, ClipInteractionProvider } from '@waveform-playlist/browser';
import { BeatsAndBarsProvider } from '@waveform-playlist/ui-components';

<WebAudioProvider arrangement={arrangement}>
  <BeatsAndBarsProvider bpm={120} timeSignature={[4, 4]} snapTo="beat">
    <ClipInteractionProvider snap>
      <WaveformEditor />
    </ClipInteractionProvider>
  </BeatsAndBarsProvider>
</WebAudioProvider>
```

`ClipInteractionProvider` handles all the drag sensors, collision detection, snap modifiers, and drag handlers internally. Clips inside a `ClipInteractionProvider` can be dragged and trimmed; `Waveform` needs no prop for it.

When `snap` is `true`, the provider reads from `BeatsAndBarsProvider` context:
- If `scaleMode="beats"` and `snapTo` is `"beat"` or `"bar"` → clips snap to the beat/bar grid
- If `scaleMode="beats"` and `snapTo` is `"off"` → clips do not snap (the beats timescale draws no time grid to snap to)
- Otherwise (`scaleMode="temporal"`, or no `BeatsAndBarsProvider`) → clips snap to the timescale grid: the smallest tick step the timescale draws at the current zoom (at 48000 Hz, half a second at 256 or 512 samples per pixel, a second at 1024, five seconds from 2048 to 8192), landing exactly on its ticks. That step is never under one sample: zoomed in further, the timescale and the snap keep the finest step of one sample or more.

`snap` can also be a function, your own snap for moves and trims alike: it gets an absolute timeline position in samples and returns the snapped one. Core's `snapSampleToBeats` and `snapSampleToStep` are the built-in grids, to compose with; keep the function's identity stable (`useCallback`, `useMemo`). Left out, `snap` is inherited from a `ClipInteractionOptions` or `ClipInteractionProvider` above, so a nested provider that must not snap says `snap={false}`.

```tsx
import { snapSampleToStep } from '@waveform-playlist/core';

// Snap to tenths of a second at any zoom
const snap = useCallback(
  (samplePos: number) => snapSampleToStep(samplePos, { num: 1, den: 10 }, sampleRate),
  [sampleRate]
);

<ClipInteractionProvider snap={snap}>
  <WaveformEditor />
</ClipInteractionProvider>
```

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `snap` | `boolean \| SnapFunction` | inherited, `false` at the top | `true`: the built-in snap (beats grid, none, or timescale grid, from context). A function: your own snap. `false`: no snap |
| `touchOptimized` | `boolean` | inherited, `false` at the top | 250ms delay activation for touch input, and wider (24px) clip trim handles |

:::info Advanced: Manual DragDropProvider Setup

For full control over drag sensors, modifiers, and handlers, you can bypass `ClipInteractionProvider` and configure `DragDropProvider` directly with `useClipDragHandlers`, `useDragSensors`, `ClipCollisionModifier`, and `SnapToGridModifier`. See the [LLM API Reference](/docs/llm-reference) for the complete hook and modifier signatures.

:::

### Snap Modes

- **`'bar'`** — Clips snap to bar boundaries (e.g., every 4 beats in 4/4 time)
- **`'beat'`** — Clips snap to individual beat boundaries
- **`'off'`** — Free positioning, no snapping

The modifier snaps the clip's **absolute position** to the grid, not the drag delta. This means an off-grid clip will snap to the nearest grid line, not stay at its original offset.

## PPQN (Pulses Per Quarter Note)

All beat/bar math uses **192 PPQN** — the same resolution as [Tone.js](https://tonejs.github.io/)'s internal transport. Positions are converted to integer ticks to avoid floating-point errors with non-integer beat durations.

The core math utilities are available from `@waveform-playlist/core`:

```tsx
import {
  ticksPerBeat,      // (timeSignature, ppqn = PPQN) => ticks per beat
  ticksPerBar,       // (timeSignature, ppqn = PPQN) => ticks per bar
  samplesToTicks,    // (samples, bpm, sampleRate, ppqn = PPQN) => ticks
  ticksToSamples,    // (ticks, bpm, sampleRate, ppqn = PPQN) => samples
  snapToGrid,        // (ticks, gridTicks) => nearest grid tick
  snapSampleToBeats, // (samplePos, { snapTo, bpm, sampleRate, meterEntries, ppqn? }) => the snapped sample
  PPQN,              // 192
} from '@waveform-playlist/core';
```

### Why integer ticks?

Millisecond-based modular arithmetic breaks with non-integer beat durations. For example, at 119 BPM a beat is ~504.2 ms — checking `counter % 504.2 === 0` fails due to floating-point precision. Integer tick space (192 ticks per beat) eliminates this entirely.

## Time Signatures

Supported time signatures include any `[beats, noteValue]` combination:

| Signature | Beats per bar | Note value | Ticks per bar |
|-----------|---------------|------------|---------------|
| 4/4 | 4 | Quarter | 768 |
| 3/4 | 3 | Quarter | 576 |
| 6/8 | 6 | Eighth | 576 |
| 2/2 | 2 | Half | 768 |
| 5/4 | 5 | Quarter | 960 |
| 7/8 | 7 | Eighth | 672 |

## Dynamic BPM and Time Signature

The provider props are reactive — changing `bpm` or `timeSignature` re-renders the timescale and updates the snap grid:

```tsx
const [bpm, setBpm] = useState(120);
const [timeSig, setTimeSig] = useState<[number, number]>([4, 4]);

<BeatsAndBarsProvider bpm={bpm} timeSignature={timeSig} snapTo="beat">
  <input
    type="number"
    value={bpm}
    onChange={(e) => setBpm(Number(e.target.value))}
  />
  {/* Waveforms stretch/compress as BPM changes */}
</BeatsAndBarsProvider>
```

## Temporal Mode Fallback

The `SmartScale` component (used internally by `Waveform`) checks for `BeatsAndBarsProvider`. Without it, or with `scaleMode="temporal"`, the timescale renders in temporal mode (`m:ss`, `h:mm:ss` from an hour, with decimals when zoomed in far enough that its minor step has a fraction of a second). You can also let users switch between modes — see the [Beats & Bars example](/examples/beats-and-bars) for a complete implementation with a mode selector.

## See Also

- [Beats & Bars Example](/examples/beats-and-bars) — Interactive demo with BPM, time signature, and snap controls
- [Loading Audio](/docs/react/guides/loading-audio) — Placeholders while audio loads, pre-computed peaks
- [Track Management](/docs/react/guides/track-management) — Drag and trim clips
