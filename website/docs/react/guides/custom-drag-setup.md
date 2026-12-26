---
sidebar_position: 13
description: 'Advanced: manually configure DragDropProvider with custom sensors, modifiers, and drag handlers for clip interactions'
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
import { Accessibility } from '@dnd-kit/dom';
import { RestrictToHorizontalAxis } from '@dnd-kit/abstract/modifiers';
import type { Modifiers, Plugins } from '@dnd-kit/abstract'; // The types of a modifier and a plugin list
import {
  useAudioSettings, // sampleRate: what a pixel is in seconds
  useZoom,
  useDragSensors,
  ClipInteractionOptions, // Tells the clips they can be dragged and trimmed
  ClipCollisionModifier,
  SnapToGridModifier, // Only if using snap-to-grid
  useSnapFunction, // The built-in snap of a SnapTo value
} from '@waveform-playlist/browser';
import {
  useArrangement, // The arrangement's tracks, for the collision modifier
  useEditorControls,
  useClipDragHandlers,
  WaveformEditor,
} from '@waveform-playlist/browser/web-audio';
```

## Basic Setup (No Snap)

The minimal setup for interactive clips with collision detection:

```tsx
// dnd-kit's default plugins without its Accessibility plugin (see the note below).
const withoutAccessibility = (defaults: Plugins): Plugins =>
  defaults.filter((plugin) => plugin !== Accessibility);

function PlaylistWithDrag() {
  const arrangement = useArrangement();
  const { samplesPerPixel } = useZoom();
  const { sampleRate } = useAudioSettings();
  const { setSelectedClipId } = useEditorControls();

  // Configure drag sensors (a drag starts once the pointer has moved more than 3px)
  const sensors = useDragSensors();

  // Get drag event handlers for clip move and boundary trim
  const { onDragStart: handleDragStart, onDragMove, onDragEnd } = useClipDragHandlers();

  // Select the clip, and its track with it: a finger's drag sends no press that would
  const onDragStart = (event) => {
    const clipId = event.operation?.source?.data?.clipId;
    if (clipId) setSelectedClipId(clipId);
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
      plugins={withoutAccessibility}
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

- **`useDragSensors()`** — Configures pointer activation. A drag starts past 3 px (`mouseDistance`). Pass `{ touchOptimized: true }` for mobile (250ms touch delay, then the same 3 px).
- **`useClipDragHandlers()`** — Returns `onDragStart`, `onDragMove`, `onDragEnd` for clip movement and boundary trimming, on the provider's arrangement (it reads it from context, so the component must be under `WebAudioProvider`; it throws elsewhere). A move is one `arrangement.moveClip()` on drop; a trim is previewed in the view while it is dragged and is one `arrangement.trimClip()` on release, so the tracks change once per drag and not per pointer move. Each is one undo step, and one made while no engine is attached is kept. From a clip drag's start to its end (or the unmount of the component that holds the handlers), `useEditorControls().undo()` / `redo()` and the undo keys do nothing, so a drag in a `DragDropProvider` of your own is covered too. A track-reorder drag is covered when `ClipInteractionProvider` handles it; an `onDragEnd` of your own for track reordering is not.
- **`ClipCollisionModifier`** — Prevents clips from overlapping on the same track. Give it the arrangement's tracks, `tracks: () => arrangement.getTracks()`: a move stops at a clip still loading as `arrangement.moveClip()` does on the drop (where its length is known from a `duration` or peaks, else at its start). `useTimeline().tracks` holds loaded clips only, so a move drawn from them can pass over a clip still loading and then land short of where it was drawn. A function also keeps the configured modifier stable, so you can memoise the `modifiers` array without rebuilding it each time tracks change.
- **Feedback plugin config is per-entity** — the clip components declare their own `@dnd-kit` Feedback settings (no drop animation on clip moves, no Feedback on trim handles) via `useDraggable({ plugins })`, so a plain `DragDropProvider` needs no `plugins` prop for them.
- **`plugins={withoutAccessibility}`** — leaves out dnd-kit's `Accessibility` plugin, as `ClipInteractionProvider` does. No sensor here drags with the keyboard. The plugin adds instructions for a keyboard drag to the page and announces each drag in English with internal ids; on the clip parts, which write their own role, description and `tabindex`, it still sets `aria-grabbed` and `aria-disabled`. What a user meets instead: the clip is an option of a list, which the [keys of a focused clip](./editing-clips.md#keyboard) edit, and its header and trim handles are for the pointer only.
- **`RestrictToHorizontalAxis`** — Constrains drag to horizontal movement only.

:::

## Adding Snap-to-Grid

A snap is one function: it takes an absolute timeline position in samples (of the provider's sample rate) and returns the snapped position. Give the same function to `SnapToGridModifier` (clip moves) and to `useClipDragHandlers` as `snapSamplePosition` (boundary trims), so both land on the same grid. Keep the function's identity stable, so the `modifiers` array is not rebuilt on every render.

### Built-in Snap Values

`useSnapFunction(snap)` gives the function `ClipInteractionProvider` builds for a snap value, so a drag setup of your own snaps exactly as the built-in one: it takes a value of core's `SnapTo` (`'smart'`, `'beat'`, `'1/16'`, `'decisecond'` …; see [Snap-to-Grid](/docs/react/guides/beats-and-bars#snap-to-grid) for what each does) and returns the snap function, or `undefined` for no snap. It reads the zoom, the sample rate and the `BeatsAndBarsProvider` above (its tempo for the musical values, its scale mode for `'smart'`) itself, and returns a new function only when one of them, or the value, changes.

```tsx
import type { SnapTo } from '@waveform-playlist/core';

function PlaylistWithSnap({ snapTo }: { snapTo: SnapTo }) {
  const arrangement = useArrangement();
  const { sampleRate } = useAudioSettings();
  const { samplesPerPixel } = useZoom();

  // One snap function for moves and trims; undefined when there is no snap
  const snap = useSnapFunction(snapTo);

  const sensors = useDragSensors();
  const { onDragStart, onDragMove, onDragEnd } = useClipDragHandlers({
    snapSamplePosition: snap, // Snaps boundary trims to the grid
  });

  // Build modifiers array — snap modifier only when there is a snap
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
      plugins={withoutAccessibility}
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

`undefined` means no snap: `'off'`, a musical value without a `BeatsAndBarsProvider` above the caller, a musical value or `'smart'` in beats mode under one with no tempo (`hasTempo` false: the provider warns about its props), a value that is not a `SnapTo`, and `'smart'` at a zoom where the ruler drawn has no step. The two that are mistakes warn in development builds. The function returns whole samples. Given a function instead of a value, `useSnapFunction` returns it as it is.

### A Snap of Your Own

For a grid none of the values gives, write the function yourself. Core exports the pieces the built-in snap is made of: `snapSampleToStep` (a step of seconds, given as a fraction `{ num, den }`), `snapSampleToBeats` (the musical values, at one bpm), and `snapSample` (any `SnapTo` value, with the tempo and zoom you pass). `BeatsAndBarsProvider` has one meter; a snap of your own can follow a meter that changes:

```tsx
import { snapSampleToBeats } from '@waveform-playlist/core';

// 4/4 for two bars, then 7/8, at 120 bpm (ticks at 192 per quarter note)
const meterEntries = [
  { tick: 0, numerator: 4, denominator: 4 },
  { tick: 1536, numerator: 7, denominator: 8 },
];

const snap = useCallback(
  (samplePos: number) =>
    snapSampleToBeats(samplePos, { snapTo: 'beat', bpm: 120, sampleRate, meterEntries }),
  [sampleRate]
);
```

`snapSampleToBeats` converts the position to ticks without rounding it, snaps it within its bar and converts it back to a whole sample, at the transport's 192 ticks per quarter note unless you pass `ppqn`.

`snapSampleToStep` lands on the tick's own sample, the sample a clip at the tick's time starts at and whose pixel the ruler draws the tick at (`Math.round(k * num * sampleRate / den)` at the common rates), also where a step is not a whole number of samples (1/200 s at 44100 Hz is 220.5 samples). For a step under one sample, which the ruler never draws, it returns the position unchanged.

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

| Mechanism                | What it snaps                             | Where configured                        |
| ------------------------ | ----------------------------------------- | --------------------------------------- |
| **`SnapToGridModifier`** | Clip **moves** (whole clip dragging)      | `modifiers` array on `DragDropProvider` |
| **`snapSamplePosition`** | Boundary **trims** (adjusting clip edges) | `useClipDragHandlers()` option          |

Both snap the **absolute position** to the grid, not the drag delta. This means an off-grid clip will snap to the nearest grid line when moved. Give both the same function, and moves and trims land on the same grid. Give `ClipInteractionOptions` the value too (`<ClipInteractionOptions enabled snap={snap}>`): a drawn selection, a click that seeks and an annotation's edge read it from there. Without it, clips snap and those do not.

## Annotation Edges Need No Wiring Here

A clip drag setup has no annotation branch. `<WaveformAnnotationBoxes>` has its own `DragDropProvider` around the row of boxes and calls `useAnnotationDragHandlers` itself, so the drag of an annotation edge never reaches a `DragDropProvider` of yours above the view, and your clip handlers do not have to tell the two kinds of drag apart.

```tsx
<DragDropProvider
  sensors={sensors}
  plugins={withoutAccessibility}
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

Whether an edge can be dragged is the provider's `editable` option, and `linkEndpoints` decides whether it takes its neighbour along (see the [Annotations guide](/docs/react/guides/annotations)). The annotation drag takes two settings from the `ClipInteractionOptions` (or `ClipInteractionProvider`) above: `touchOptimized`, with which a touch on an edge handle must be held 250 ms, then moved more than 3 px, before the edge moves, and `snap`, the grid the edge lands on.

`useAnnotationDragHandlers` stays exported for a row of boxes you draw yourself; that row needs a `DragDropProvider` of its own. The hook reads the same `snap`.

## Touch-Optimized Sensors

For mobile, configure touch-optimized sensors with a 250ms delay:

```tsx
const sensors = useDragSensors({ touchOptimized: true });
```

This uses delay-based activation for touch events (distinguishes drag from scroll) while keeping distance-based activation for mouse/pen. At the end of the hold the item is picked up; it moves once the finger has moved more than 3 px (core's `DRAG_THRESHOLD`; `mouseDistance` does not change it), so a finger that wobbles moves nothing.

The sensors do not change the clips. `touchOptimized` on `ClipInteractionOptions` widens the trim handles, and lets a swipe that starts on a header, a handle or a track's grip scroll until the touch has been held (`touch-action: manipulation`; without it the browser takes no gesture there):

```tsx
<ClipInteractionOptions enabled touchOptimized>
  <WaveformEditor />
</ClipInteractionOptions>
```

Set both. The option alone sets no sensor for the clips and the grips: with `useDragSensors()` a finger that moves sideways on a header, or in any direction on a grip, drags at once, and a swipe there does not scroll. The sensors alone leave the narrow handles, and a swipe on these parts does nothing. `<ClipInteractionProvider touchOptimized>` does both by itself.

The [Custom Drag Setup example](/examples/custom-drag-setup) runs this setup, with a checkbox for each of the two options.

## `ClipInteractionOptions`

The view reads four options from context: whether clips can be edited (dragged, trimmed, and moved with the keys of a [focused clip](./editing-clips.md)), whether its parts are set up for touch (24px trim handles instead of 8px), how a pointer snaps, and the keys of a focused clip. `Waveform` takes none as a prop. `ClipInteractionProvider` sets them all for you; with your own `DragDropProvider`, `ClipInteractionOptions` is how you set them. `snap` is for what the view drags itself (a selection, the click that seeks, an annotation's edge) and for a `ClipInteractionProvider` below: with your own `DragDropProvider` you wire the snap of the clips yourself (above).

Under `MediaElementProvider`, whose one track is not edited, `snap` and `touchOptimized` work and `enabled` has nothing to act on.

| Prop             | Type                     | Default                                               | Description                                                                                                                                                                                                                                                                                                           |
| ---------------- | ------------------------ | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`        | `boolean`                | inherited, `false` at the top                         | Clips below can be dragged and trimmed. Without it they show no trim handles and their headers do not drag                                                                                                                                                                                                            |
| `touchOptimized` | `boolean`                | inherited, `false` at the top                         | Clips below get 24px trim handles, and a touch on an annotation's edge must be held 250 ms and then moved more than 3 px. A swipe on a clip's header, a trim handle, an annotation's edge or a track's grip may scroll. Whether a clip or a grip waits for the hold is up to [your sensors](#touch-optimized-sensors) |
| `snap`           | `SnapTo \| SnapFunction` | inherited, `'off'` at the top                         | The snap of drawn selections, seek clicks and annotation edges below, and of a `ClipInteractionProvider` below that has no `snap` of its own                                                                                                                                                                          |
| `shortcuts`      | `ClipShortcutMap`        | inherited, core's `DEFAULT_CLIP_SHORTCUTS` at the top | Keys of a focused clip in place of the defaults: one binding per action, and an action left out keeps its own ([Editing Clips](./editing-clips.md#keyboard))                                                                                                                                                          |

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

| Option           | Type      | Default | Description                                                                                                                                                                          |
| ---------------- | --------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `touchOptimized` | `boolean` | `false` | Enable 250ms touch delay                                                                                                                                                             |
| `touchDelay`     | `number`  | `250`   | Delay in ms for touch activation                                                                                                                                                     |
| `touchTolerance` | `number`  | `5`     | Pixel tolerance during touch delay                                                                                                                                                   |
| `mouseDistance`  | `number`  | `3`     | How far the pointer moves before a drag starts, in pixels: past it, not at it (core's `DRAG_THRESHOLD`). Along the timeline only, for a clip, a trim handle and an annotation's edge |

### `useSnapFunction(snap)`

| Parameter | Type                                          | Description                                                                                             |
| --------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `snap`    | `SnapTo \| SnapFunction \| null \| undefined` | A snap value, or a function (returned as it is). `null` and `undefined` give no snap, without a warning |

Returns `SnapFunction | undefined`. It works under `WebAudioProvider` and `MediaElementProvider`, and throws outside a provider.

### `useClipDragHandlers(options?)`

| Option               | Type                         | Required | Description                      |
| -------------------- | ---------------------------- | -------- | -------------------------------- |
| `snapSamplePosition` | `(sample: number) => number` | No       | Snap function for boundary trims |

The tracks, the engine and the zoom level are not options: the hook works on the arrangement of the nearest `WebAudioProvider` (`useArrangement()`) at its zoom level (`useZoom()`) and throws outside one and under `MediaElementProvider`. It commits the clip and track picked up at drag start, by their ids (so a reorder or a clip arriving earlier in the row during the drag does not move another clip); a move whose clip is no longer in that track at the drop is dropped with a console warning. The draggable ids are `clip/<trackId>/<clipId>` for the move and `clip-boundary-left/<trackId>/<clipId>`, `clip-boundary-right/<trackId>/<clipId>` for the trim handles; the drag data keeps `clipId`, `trackIndex` and `clipIndex`, and carries `trackId`, the id of the clip's track, for every clip `<WaveformTracks>` draws. The hook, `ClipCollisionModifier` and the track selection of `ClipInteractionProvider` find the track by `trackId`, and by `trackIndex` only for data that has none. Each move of a trim handle is constrained by `arrangement.constrainTrimDelta` and drawn as a preview of the dragged clip only; the release makes one `arrangement.trimClip()`. A move or a trim released while no engine is attached (before the first build, during a rebuild) is kept, and the next engine plays it. See [`useClipDragHandlers` and `useClipSplitting` read the arrangement from the provider](/docs/react/upgrading#useclipdraghandlers-and-useclipsplitting-read-the-arrangement-from-the-provider).

### `ClipCollisionModifier.configure(options)`

| Option            | Type                                                                 | Description                                                                                                                                                                                                                                                                                             |
| ----------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tracks`          | `readonly ArrangementTrack[] \| (() => readonly ArrangementTrack[])` | The tracks to collide with, or a function returning them (keeps the configured modifier stable while tracks change). Pass the arrangement's, `() => arrangement.getTracks()`: clips still loading are neighbours as they are for `moveClip`. `useTimeline().tracks` (loaded clips only) is accepted too |
| `samplesPerPixel` | `number`                                                             | Current zoom level                                                                                                                                                                                                                                                                                      |
| `sampleRate`      | `number`                                                             | The provider's sample rate (`useAudioSettings().sampleRate`). Required: clip times are seconds, and a pixel is `samplesPerPixel / sampleRate` seconds. Without it the modifier leaves the drag unconstrained and warns once                                                                             |

### `SnapToGridModifier.configure(options)`

| Option            | Type                                 | Description                                                                                                                                                        |
| ----------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `snap`            | `(samplePosition: number) => number` | Snaps an absolute timeline position, in samples of the view, and returns the snapped one: the function of `useSnapFunction`, or your own. Keep its identity stable |
| `samplesPerPixel` | `number`                             | Current zoom level                                                                                                                                                 |

## See Also

- [Beats & Bars](/docs/react/guides/beats-and-bars) — Musical timescale with `ClipInteractionProvider`
- [Annotations guide](/docs/react/guides/annotations) — the annotation boxes and the drag of their edges
- [LLM API Reference](/docs/llm-reference) — Complete TypeScript interfaces
