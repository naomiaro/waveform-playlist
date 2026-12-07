---
sidebar_position: 13
description: "Advanced: manually configure DragDropProvider with custom sensors, modifiers, and drag handlers for clip interactions"
---

# Custom Drag Setup

For most use cases, [`ClipInteractionProvider`](/docs/react/guides/beats-and-bars#snap-to-grid) handles all clip drag/move/trim/snap/collision setup automatically. This guide covers the **manual approach** — configuring `DragDropProvider` directly when you need full control over sensors, modifiers, or drag behavior.

## When to Use Manual Setup

Use this approach when you need to:

- Add custom modifiers beyond snap-to-grid and collision detection
- Customize drag start behavior (e.g., custom track selection logic)
- Use custom sensors or activation constraints
- Handle drag events with side effects not covered by the provider

For standard clip interactions, use `ClipInteractionProvider` instead — it eliminates ~120 lines of boilerplate.

## Required Imports

```tsx
import { useMemo } from 'react';
import { DragDropProvider } from '@dnd-kit/react';
import { RestrictToHorizontalAxis } from '@dnd-kit/abstract/modifiers';
import type { Modifiers } from '@dnd-kit/abstract'; // The type of a modifier list
import {
  useAudioSettings,      // sampleRate: what a pixel is in seconds
  useZoom,
  useTimeline,  // The loaded tracks, to select the dragged clip's track
  useArrangement, // The arrangement's tracks, for the collision modifier
  useEditorControls,
  useClipDragHandlers,
  useDragSensors,
  ClipCollisionModifier,
  SnapToGridModifier,     // Only if using snap-to-grid
  ClipInteractionOptions, // Tells the clips they can be dragged and trimmed
  WaveformEditor,
} from '@waveform-playlist/browser';
```

## Basic Setup (No Snap)

The minimal setup for interactive clips with collision detection:

```tsx
function PlaylistWithDrag() {
  const { tracks } = useTimeline();
  const arrangement = useArrangement();
  const { samplesPerPixel } = useZoom();
  const { sampleRate } = useAudioSettings();
  const { setSelectedTrackId } = useEditorControls();

  // Configure drag sensors (pointer activation with 1px distance threshold)
  const sensors = useDragSensors();

  // Get drag event handlers for clip move and boundary trim
  const {
    onDragStart: handleDragStart,
    onDragMove,
    onDragEnd,
  } = useClipDragHandlers();

  // Auto-select track when dragging starts
  const onDragStart = (event) => {
    // The id, not `trackIndex`: the row is the one the clip was drawn in.
    const trackId = event.operation?.source?.data?.trackId;
    if (tracks.some((track) => track.id === trackId)) {
      setSelectedTrackId(trackId);
    }
    handleDragStart(event);
  };

  // Memoized: an array built in the JSX is a new `modifiers` prop on every render.
  const modifiers = useMemo(
    () => [
      RestrictToHorizontalAxis,
      // A function of the arrangement's tracks: clips still loading are
      // neighbours too, as for the moveClip of the drop.
      ClipCollisionModifier.configure({
        tracks: () => arrangement.getTracks(),
        samplesPerPixel,
        sampleRate,
      }),
    ],
    [arrangement, samplesPerPixel, sampleRate]
  );

  return (
    <DragDropProvider
      sensors={sensors}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
      modifiers={modifiers}
    >
      <ClipInteractionOptions enabled>
        <WaveformEditor />
      </ClipInteractionOptions>
    </DragDropProvider>
  );
}
```

:::note Key Components

- **`useDragSensors()`** — Configures pointer activation. Pass `{ touchOptimized: true }` for mobile (250ms touch delay).
- **`useClipDragHandlers()`** — Returns `onDragStart`, `onDragMove`, `onDragEnd` for clip movement and boundary trimming, on the provider's arrangement (it reads it from context, so the component must be under `WebAudioProvider`; it throws elsewhere). A move is one `arrangement.moveClip()` on drop; a trim is previewed in the view while it is dragged and is one `arrangement.trimClip()` on release, so the tracks change once per drag and not per pointer move. Each is one undo step, and one made while no engine is attached is kept. From a clip drag's start to its end (or the unmount of the component that holds the handlers), `useEditorControls().undo()` / `redo()` and the undo keys do nothing, so a drag in a `DragDropProvider` of your own is covered too. A track-reorder drag is covered when `ClipInteractionProvider` handles it; an `onDragEnd` of your own for track reordering is not.
- **`ClipCollisionModifier`** — Prevents clips from overlapping on the same track. Give it the arrangement's tracks, `tracks: () => arrangement.getTracks()`: a move stops at a clip still loading as `arrangement.moveClip()` does on the drop (where its length is known from a `duration` or peaks, else at its start). `useTimeline().tracks` holds loaded clips only, so a move drawn from them can pass over a clip still loading and then land short of where it was drawn. A function also keeps the configured modifier stable, so you can memoise the `modifiers` array without rebuilding it each time tracks change.
- **Feedback plugin config is per-entity** — the clip components declare their own `@dnd-kit` Feedback settings (no drop animation on clip moves, no Feedback on trim handles) via `useDraggable({ plugins })`, so a plain `DragDropProvider` needs no `plugins` prop for them.
- **`RestrictToHorizontalAxis`** — Constrains drag to horizontal movement only.

:::

## Adding Snap-to-Grid

A snap is one function: it takes an absolute timeline position in samples (of the provider's sample rate) and returns the snapped position. Give the same function to `SnapToGridModifier` (clip moves) and to `useClipDragHandlers` as `snapSamplePosition` (boundary trims), so both land on the same grid. Core exports the two grids the library uses itself, `snapSampleToBeats` and `snapSampleToStep`. Keep the function's identity stable (`useMemo` or `useCallback`), so the `modifiers` array is not rebuilt on every render.

### Beats & Bars Snap

For musical grid snapping, snap with `snapSampleToBeats`:

```tsx
import { snapSampleToBeats } from '@waveform-playlist/core';
import { useBeatsAndBars } from '@waveform-playlist/ui-components';

function PlaylistWithBeatsSnap() {
  const arrangement = useArrangement();
  const { sampleRate } = useAudioSettings();
  const { samplesPerPixel } = useZoom();
  const beatsAndBars = useBeatsAndBars(); // null outside a BeatsAndBarsProvider

  // One snap function for moves and trims; undefined when the snap is off
  const snap = useMemo(() => {
    if (!beatsAndBars || beatsAndBars.snapTo === 'off') return undefined;
    const { bpm, timeSignature, snapTo } = beatsAndBars;
    const meterEntries = [{ tick: 0, numerator: timeSignature[0], denominator: timeSignature[1] }];
    return (samplePos: number) =>
      snapSampleToBeats(samplePos, { snapTo, bpm, sampleRate, meterEntries });
  }, [beatsAndBars, sampleRate]);

  const sensors = useDragSensors();
  const { onDragStart, onDragMove, onDragEnd } = useClipDragHandlers({
    snapSamplePosition: snap, // Snaps boundary trims to the grid
  });

  // Build modifiers array — snap modifier only when snap is enabled
  const modifiers = useMemo(() => {
    const mods: Modifiers = [RestrictToHorizontalAxis];

    if (snap) {
      mods.push(SnapToGridModifier.configure({ snap, samplesPerPixel }));
    }

    mods.push(
      ClipCollisionModifier.configure({
        tracks: () => arrangement.getTracks(),
        samplesPerPixel,
        sampleRate,
      })
    );
    return mods;
  }, [snap, arrangement, samplesPerPixel, sampleRate]);

  return (
    <DragDropProvider
      sensors={sensors}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
      modifiers={modifiers}
    >
      <ClipInteractionOptions enabled>
        <WaveformEditor />
      </ClipInteractionOptions>
    </DragDropProvider>
  );
}
```

`snapSampleToBeats` converts the position to ticks, snaps it within its bar and converts it back, at the transport's 192 ticks per quarter note unless you pass `ppqn`. For a meter that changes, pass the meter entries instead of one.

### Timescale Snap

For time-based grid snapping, snap to the smallest tick step the timescale draws at the current zoom, the `minorMinor` step of `timeRulerSteps`:

```tsx
import { snapSampleToStep, timeRulerSteps } from '@waveform-playlist/core';

// In your component:
const snap = useMemo(() => {
  // A fraction of seconds, { num, den }, one sample or more; null for a zoom or rate that is not a finite number above 0
  const step = timeRulerSteps(sampleRate / samplesPerPixel, sampleRate)?.minorMinor;
  return step ? (samplePos: number) => snapSampleToStep(samplePos, step, sampleRate) : undefined;
}, [samplesPerPixel, sampleRate]);

// The same function for boundary trims; undefined does not snap
const { onDragStart, onDragMove, onDragEnd } = useClipDragHandlers({ snapSamplePosition: snap });

// Snap modifier for clip moves, only when there is a step
const modifiers = useMemo(() => {
  const mods: Modifiers = [RestrictToHorizontalAxis];
  if (snap) {
    mods.push(SnapToGridModifier.configure({ snap, samplesPerPixel }));
  }
  mods.push(
    ClipCollisionModifier.configure({
      tracks: () => arrangement.getTracks(),
      samplesPerPixel,
      sampleRate,
    })
  );
  return mods;
}, [snap, arrangement, samplesPerPixel, sampleRate]);
```

`snapSampleToStep` lands on the tick's own sample, the sample a clip at the tick's time starts at and whose pixel the ruler draws the tick at (`Math.round(k * num * sampleRate / den)` at the common rates), also where a step is not a whole number of samples (1/200 s at 44100 Hz is 220.5 samples). For a step under one sample, which the ruler never draws, it returns the position unchanged. `ClipInteractionProvider` with `snap` builds this same function for you, except in beats mode, where it snaps to the beats grid, or not at all with `snapTo: 'off'`.

## Modifier Order

The order of modifiers matters:

```
[RestrictToHorizontalAxis, SnapToGridModifier?, ClipCollisionModifier]
```

1. **RestrictToHorizontalAxis** — Applied first (efficient, constrains axis)
2. **SnapToGridModifier** — Applied second (snaps to grid, if enabled)
3. **ClipCollisionModifier** — Applied last (validates snapped position against other clips)

## Two Types of Snapping

There are two separate snap mechanisms:

| Mechanism | What it snaps | Where configured |
|-----------|--------------|-----------------|
| **`SnapToGridModifier`** | Clip **moves** (whole clip dragging) | `modifiers` array on `DragDropProvider` |
| **`snapSamplePosition`** | Boundary **trims** (adjusting clip edges) | `useClipDragHandlers()` option |

Both snap the **absolute position** to the grid, not the drag delta. This means an off-grid clip will snap to the nearest grid line when moved. Give both the same function, and moves and trims land on the same grid.

## Annotation Edges Need No Wiring Here

A clip drag setup has no annotation branch. `<WaveformAnnotationBoxes>` has its own `DragDropProvider` around the row of boxes and calls `useAnnotationDragHandlers` itself, so the drag of an annotation edge never reaches a `DragDropProvider` of yours above the view, and your clip handlers do not have to tell the two kinds of drag apart.

```tsx
<DragDropProvider
  sensors={sensors}
  onDragStart={onDragStart}
  onDragMove={onDragMove}
  onDragEnd={onDragEnd}
  modifiers={modifiers} // the memoized list of the Basic Setup
>
  <ClipInteractionOptions enabled>
    {/* The clip handlers above; the annotation boxes inside the view handle their own edges. */}
    <WaveformEditor />
  </ClipInteractionOptions>
</DragDropProvider>
```

Whether an edge can be dragged is the provider's `editable` option, and `linkEndpoints` decides whether it takes its neighbour along (see the [Annotations guide](/docs/react/guides/annotations)). The one setting the annotation drag takes from above is `touchOptimized` of `ClipInteractionOptions` (or `ClipInteractionProvider`): with it, a touch on an edge handle must be held 250 ms before the drag starts.

`useAnnotationDragHandlers` stays exported for a row of boxes you draw yourself; that row needs a `DragDropProvider` of its own.

## Touch-Optimized Sensors

For mobile, configure touch-optimized sensors with a 250ms delay:

```tsx
const sensors = useDragSensors({ touchOptimized: true });
```

This uses delay-based activation for touch events (distinguishes drag from scroll) while keeping distance-based activation for mouse/pen.

The sensors do not change the size of the trim handles. Widen them with `touchOptimized` on `ClipInteractionOptions`:

```tsx
<ClipInteractionOptions enabled touchOptimized>
  <WaveformEditor />
</ClipInteractionOptions>
```

`<ClipInteractionProvider touchOptimized>` does both by itself.

The [Custom Drag Setup example](/examples/custom-drag-setup) runs this setup, with a checkbox for each of the two options.

## `ClipInteractionOptions`

Clips read two options from context: whether they can be dragged and trimmed, and whether their trim handles are widened for touch (24px instead of 8px). `Waveform` takes neither as a prop. `ClipInteractionProvider` sets both for you; with your own `DragDropProvider`, `ClipInteractionOptions` is how you set them. A third, `snap`, is read by a `ClipInteractionProvider` below it, not by the clips: with your own `DragDropProvider` you wire the snap yourself (above).

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `enabled` | `boolean` | inherited, `false` at the top | Clips below can be dragged and trimmed. Without it they show no trim handles and their headers do not drag |
| `touchOptimized` | `boolean` | inherited, `false` at the top | Clips below get 24px trim handles |
| `snap` | `boolean \| SnapFunction` | inherited, `false` at the top | The snap a `ClipInteractionProvider` below uses when it has no `snap` of its own |

A prop you leave out keeps the value from the nearest `ClipInteractionOptions` or `ClipInteractionProvider` above, so it can also be nested to change one option for part of the tree. `ClipInteractionProvider` follows the same rule for its own `touchOptimized` (left out, it takes the value from above for its sensors and for the handles) and for its own `snap`.

```tsx
<ClipInteractionProvider touchOptimized>
  {/* Touch-delay sensors, but the normal 8px handles */}
  <ClipInteractionOptions touchOptimized={false}>
    <WaveformEditor />
  </ClipInteractionOptions>
</ClipInteractionProvider>
```

## Hook Reference

### `useDragSensors(options?)`

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `touchOptimized` | `boolean` | `false` | Enable 250ms touch delay |
| `touchDelay` | `number` | `250` | Delay in ms for touch activation |
| `touchTolerance` | `number` | `5` | Pixel tolerance during touch delay |

### `useClipDragHandlers(options?)`

| Option | Type | Required | Description |
|--------|------|----------|-------------|
| `snapSamplePosition` | `(sample: number) => number` | No | Snap function for boundary trims |

The tracks, the engine and the zoom level are not options: the hook works on the arrangement of the nearest `WebAudioProvider` (`useArrangement()`) at its zoom level (`useZoom()`) and throws outside one and under `MediaElementProvider`. It commits the clip and track picked up at drag start, by their ids (so a reorder or a clip arriving earlier in the row during the drag does not move another clip); a move whose clip is no longer in that track at the drop is dropped with a console warning. The draggable ids are `clip/<trackId>/<clipId>` for the move and `clip-boundary-left/<trackId>/<clipId>`, `clip-boundary-right/<trackId>/<clipId>` for the trim handles; the drag data keeps `clipId`, `trackIndex` and `clipIndex`, and carries `trackId`, the id of the clip's track, for every clip `<WaveformTracks>` draws. The hook, `ClipCollisionModifier` and the track selection of `ClipInteractionProvider` find the track by `trackId`, and by `trackIndex` only for data that has none. Each move of a trim handle is constrained by `arrangement.constrainTrimDelta` and drawn as a preview of the dragged clip only; the release makes one `arrangement.trimClip()`. A move or a trim released while no engine is attached (before the first build, during a rebuild) is kept, and the next engine plays it. See [`useClipDragHandlers` and `useClipSplitting` read the arrangement from the provider](/docs/react/upgrading#useclipdraghandlers-and-useclipsplitting-read-the-arrangement-from-the-provider).

### `ClipCollisionModifier.configure(options)`

| Option | Type | Description |
|--------|------|-------------|
| `tracks` | `readonly ArrangementTrack[] \| (() => readonly ArrangementTrack[])` | The tracks to collide with, or a function returning them (keeps the configured modifier stable while tracks change). Pass the arrangement's, `() => arrangement.getTracks()`: clips still loading are neighbours as they are for `moveClip`. `useTimeline().tracks` (loaded clips only) is accepted too |
| `samplesPerPixel` | `number` | Current zoom level |
| `sampleRate` | `number` | The provider's sample rate (`useAudioSettings().sampleRate`). Required: clip times are seconds, and a pixel is `samplesPerPixel / sampleRate` seconds. Without it the modifier leaves the drag unconstrained and warns once |

### `SnapToGridModifier.configure(options)`

| Option | Type | Description |
|--------|------|-------------|
| `snap` | `(samplePosition: number) => number` | Snaps an absolute timeline position, in samples of the view, and returns the snapped one: core's `snapSampleToBeats` or `snapSampleToStep`, or your own. Keep its identity stable |
| `samplesPerPixel` | `number` | Current zoom level |

## See Also

- [Beats & Bars](/docs/react/guides/beats-and-bars) — Musical timescale with `ClipInteractionProvider`
- [Annotations guide](/docs/react/guides/annotations) — the annotation boxes and the drag of their edges
- [LLM API Reference](/docs/llm-reference) — Complete TypeScript interfaces
