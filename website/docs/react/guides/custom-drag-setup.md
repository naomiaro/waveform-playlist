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
  useTimelineAxis, // Where times are drawn: what a pixel is in seconds
  useDragSensors,
  ClipInteractionOptions, // Tells the clips they can be dragged and trimmed
  ClipCollisionModifier,
  SnapToGridModifier, // Only if using snap-to-grid
  useSnapFunction, // The built-in snap of a SnapTo value
} from '@dawcore/react';
import {
  useArrangement, // The arrangement, for the collision modifier
  useEditorControls,
  useClipDragHandlers,
  WaveformEditor,
} from '@dawcore/react/web-audio';
```

## Basic Setup (No Snap)

The minimal setup for interactive clips with collision detection:

```tsx
// dnd-kit's default plugins without its Accessibility plugin (see the note below).
const withoutAccessibility = (defaults: Plugins): Plugins =>
  defaults.filter((plugin) => plugin !== Accessibility);

function PlaylistWithDrag() {
  const arrangement = useArrangement();
  const axis = useTimelineAxis();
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
    () => [RestrictToHorizontalAxis, ClipCollisionModifier.configure({ arrangement, axis })],
    [arrangement, axis]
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

- **`useDragSensors()`** — Configures pointer activation. A drag starts past 3 px (`mouseDistance`). Pass `{ touchOptimized: true }` for mobile (250ms touch delay, then the same 3 px). While a trim handle or an annotation's edge is held, the view does not scroll: neither with playback nor at its border. Call the hook below the provider; dnd-kit's own `PointerSensor` does not do this.
- **`useClipDragHandlers()`** — Returns `onDragStart`, `onDragMove`, `onDragEnd` for clip movement and boundary trimming, on the provider's arrangement (it reads it from context, so the component must be under `WebAudioProvider`; it throws elsewhere). A move is one `arrangement.moveClip()` on drop; a trim is previewed in the view while it is dragged and is one `arrangement.trimClip()` on release, so the tracks change once per drag and not per pointer move. Each is one undo step, and one made while no engine is attached is kept. From a clip drag's start to its release (or the unmount of the component that holds the handlers), `useEditorControls().undo()` / `redo()` and the undo keys do nothing, so a drag in a `DragDropProvider` of your own is covered too. To refuse a drop, do not call `onDragEnd`: the clip stays as it was. To ask first, call it later with the same event: it commits that release, until the next drag is released. The handlers leave the drag of a track alone ([its grip carries it out](#track-reordering-needs-no-wiring-here)).
- **`onDragMove`** — Pass it on as it is. A MIDI clip keeps its beats, so its length changes where the tempo does, and the view draws its move from this handler. If you wrap it, hand on both arguments, `(event, manager) => onDragMove(event, manager)`: with the event alone the clip is drawn one pointer move behind (the drop is right either way).
- **`ClipCollisionModifier`** — Prevents clips from overlapping on the same track. Give it the arrangement: it reads the tracks and the tempo at every move, so a clip stops where `arrangement.moveClip()` puts it on the drop, also when the timeline scrolls under the drag. A clip still loading is a neighbour too (where its length is known from a `duration` or peaks, else at its start). The arrangement stays the same object, so a memoised `modifiers` array is not rebuilt on every edit.
- **Feedback plugin config is per-entity** — the clip components declare their own `@dnd-kit` Feedback settings (no drop animation on clip moves, no Feedback on trim handles) via `useDraggable({ plugins })`, so a plain `DragDropProvider` needs no `plugins` prop for them.
- **`plugins={withoutAccessibility}`** — leaves out dnd-kit's `Accessibility` plugin, as `ClipInteractionProvider` does. No sensor here drags with the keyboard. The plugin adds instructions for a keyboard drag to the page and announces each drag in English with internal ids; on the clip parts, which write their own role, description and `tabindex`, it still sets `aria-grabbed` and `aria-disabled`. What a user meets instead: the clip is an option of a list, which the [keys of a focused clip](./editing-clips.md#keyboard) edit, and its header and trim handles are for the pointer only.
- **`RestrictToHorizontalAxis`** — Constrains drag to horizontal movement only. Put it first: the modifiers after it keep the clip in its row when the page scrolls.
- **A scroll during the drag** — near the left or right edge of the timeline a dragged clip scrolls it, and a wheel works meanwhile. dnd-kit's `event.operation.transform` is how far the clip went on the screen, without the scroll, and in pixels of the screen where a `zoom` or a `transform: scale` draws the editor larger or smaller. `onDragEnd` of `useClipDragHandlers()` counts both: leave the drop to it, do not work one out from `transform.x`.

:::

## Adding Snap-to-Grid

A snap is one function: it takes an absolute timeline position in samples (of the provider's sample rate) and returns the snapped position. Give the same function to `SnapToGridModifier` (clip moves) and to `useClipDragHandlers` as `snapSamplePosition` (boundary trims), so both land on the same grid. Keep the function's identity stable, so the `modifiers` array is not rebuilt on every render.

### Built-in Snap Values

`useSnapFunction(snap)` gives the function `ClipInteractionProvider` builds for a snap value, so a drag setup of your own snaps exactly as the built-in one: it takes a value of core's `SnapTo` (`'smart'`, `'beat'`, `'1/16'`, `'decisecond'` …; see [Snap-to-Grid](/docs/react/guides/beats-and-bars#snap-to-grid) for what each does) and returns the snap function, or `undefined` for no snap. It reads the zoom, the sample rate, the ruler that is drawn (`'smart'` follows it) and the tempos and time signatures of the song itself, and returns a new function only when one of them, or the value, changes.

```tsx
import type { SnapTo } from '@waveform-playlist/core';

// For no snap: a place that is returned as it is stays where it is
const noSnap = (samplePosition: number) => samplePosition;

function PlaylistWithSnap({ snapTo }: { snapTo: SnapTo }) {
  const arrangement = useArrangement();
  const axis = useTimelineAxis();

  // One snap function for moves and trims; undefined when there is no snap
  const snap = useSnapFunction(snapTo);

  const sensors = useDragSensors();
  const { onDragStart, onDragMove, onDragEnd } = useClipDragHandlers({
    snapSamplePosition: snap, // Snaps boundary trims to the grid
  });

  // The same modifiers with and without a snap
  const modifiers = useMemo<Modifiers>(
    () => [
      RestrictToHorizontalAxis,
      SnapToGridModifier.configure({ snap: snap ?? noSnap, axis }),
      ClipCollisionModifier.configure({ arrangement, axis }),
    ],
    [snap, arrangement, axis]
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

Where the snap can be switched on and off, keep `SnapToGridModifier` in the list and give it a function that returns its argument for "off". dnd-kit puts a modifier that is added to the list later at its end, after the collision, and a clip then stops on the grid line nearest to its neighbour: short of it, or drawn over it. A drag also keeps the modifiers it began with. With the list above a snap that changes while a clip is held counts from the next move, as in `<daw-editor>`.

`undefined` means no snap: `'off'`, a value that is not a `SnapTo` (with a warning in development builds), and `'smart'` at a zoom where the ruler draws no step. The function returns whole samples, but on [even bars](/docs/react/guides/beats-and-bars#even-time-or-even-bars), where it returns the line itself. Given a function instead of a value, `useSnapFunction` returns it as it is.

### A Snap of Your Own

For a grid none of the values gives, write the function yourself. Core exports the pieces the built-in snap is made of: `snapSampleToStep` (a step of seconds, given as a fraction `{ num, den }`), `snapSample` (any `SnapTo` value on the grid you pass, which `songGrid` and `timeGrid` make from the tempos and time signatures of a song), and `snapSampleToBeats` (the musical values, at one bpm). This one snaps to beats, and leaves a position more than 10 pixels from a beat where it is:

```tsx
import { snapSample, songGrid, timeGrid } from '@waveform-playlist/core';
import { useBeatsAndBars } from '@dawcore/react/ui';

const { musicalTime } = useBeatsAndBars();

const snap = useMemo(() => {
  const grid = {
    ...songGrid(musicalTime, axis),
    ...timeGrid(musicalTime, axis),
    scaleMode: 'beats' as const,
  };
  const pixelAt = (sample: number) => axis.pixelAtSeconds(sample / axis.sampleRate);
  return (samplePos: number) => {
    const line = Math.round(snapSample(samplePos, 'beat', grid));
    return Math.abs(pixelAt(line) - pixelAt(samplePos)) <= 10 ? line : samplePos;
  };
}, [musicalTime, axis]);
```

`snapSampleToStep` lands on the tick's own sample, the sample a clip at the tick's time starts at and whose pixel the ruler draws the tick at (`Math.round(k * num * sampleRate / den)` at the common rates), also where a step is not a whole number of samples (1/200 s at 44100 Hz is 220.5 samples). For a step under one sample, which the ruler never draws, it returns the position unchanged.

## Modifier Order

The order of modifiers matters:

```
[RestrictToHorizontalAxis, SnapToGridModifier, ClipCollisionModifier]
```

1. **RestrictToHorizontalAxis** — Applied first (efficient, constrains axis)
2. **SnapToGridModifier** — Applied second (snaps to grid). Leave it out only in an app that never snaps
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

`useAnnotationDragHandlers` stays exported for a row of boxes you draw yourself; that row needs a `DragDropProvider` of its own. The hook reads the same `snap`. A drop is refused as for a clip, by not calling its `onDragEnd`, when the hook is given the `preview`: without one the moves are in your list already, and the edge stays where it was dragged to.

## Track Reordering Needs No Wiring Here

A [reorder grip](/docs/react/guides/track-management#a-remove-button-and-a-reorder-grip) (`<TrackReorderGrip />`, or your own element with [`useTrackReorderHandle()`](/docs/react/api/hooks#usetrackreorderhandle)) carries out its own drag under any `DragDropProvider`. It selects the track, shows where the track would land, keeps undo and redo from acting until the drag ends, cancels when the order of the tracks changes meanwhile, and reorders the tracks at the drop, as one undo step. Do not reorder them in your `onDragEnd`.

The drop of a track cannot be refused, but its drag can, before it starts. The drag selects nothing then; a press still does:

```tsx
<DragDropProvider
  onBeforeDragStart={(event) => {
    const { data } = event.operation.source ?? {};
    if (data?.kind === 'track-reorder' && isLocked(data.trackId)) event.preventDefault();
  }}
>
```

Your provider still decides how the drag feels, with the two props of the Basic Setup:

- `sensors={useDragSensors()}`: without it dnd-kit's own sensors start the drag, and those can miss the last move of a quick one. With `{ touchOptimized: true }` a finger holds the grip for 250 ms first.
- `plugins={withoutAccessibility}`: dnd-kit's `Accessibility` plugin makes the grip, a button, a toggle (`aria-pressed`) and describes a keyboard drag on it.

The `modifiers` are for the clips only: a grip has its own, which keeps the panel on a vertical line. Your handlers get the drag's events too: `event.operation.source.data` is `{ kind: 'track-reorder', trackId }`, with no `clipId`.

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

The tracks, the engine and the axis are not options: the hook works on the arrangement of the nearest `WebAudioProvider` (`useArrangement()`) at its axis (`useTimelineAxis()`) and throws outside one and under `MediaElementProvider`. It commits the clip and track picked up at drag start, by their ids (so a reorder or a clip arriving earlier in the row during the drag does not move another clip); a move whose clip is no longer in that track at the drop is dropped with a console warning. The draggable ids are `clip/<trackId>/<clipId>` for the move and `clip-boundary-left/<trackId>/<clipId>`, `clip-boundary-right/<trackId>/<clipId>` for the trim handles; the drag data keeps `clipId`, `trackIndex` and `clipIndex`, and carries `trackId`, the id of the clip's track, for every clip `<WaveformTracks>` draws. The hook, `ClipCollisionModifier` and the track selection of `ClipInteractionProvider` find the track by `trackId`, and by `trackIndex` only for data that has none. The move of a MIDI clip, and on [even bars](/docs/react/guides/beats-and-bars#even-time-or-even-bars) of every clip, is drawn as a preview, at the length it will have where it is dropped (`<Clip drawsOwnMove>` keeps dnd-kit from moving its box). Each move of a trim handle is constrained by `arrangement.constrainTrimDelta` and drawn as a preview of the dragged clip only; the release makes one `arrangement.trimClip()`. A move or a trim released while no engine is attached (before the first build, during a rebuild) is kept, and the next engine plays it. See [`useClipDragHandlers` and `useClipSplitting` read the arrangement from the provider](/docs/react/upgrading#useclipdraghandlers-and-useclipsplitting-read-the-arrangement-from-the-provider).

### `ClipCollisionModifier.configure(options)`

| Option        | Type           | Description                                                                                                                                                                                                    |
| ------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `arrangement` | `Arrangement`  | The provider's (`useArrangement()`). Its tracks, those with clips still loading included, and its tempo are read at every move. Required: without it the modifier leaves the drag unconstrained and warns once |
| `axis`        | `TimelineAxis` | Where the clips are drawn (`useTimelineAxis()`). Required: clip times are seconds, and the axis says how many a pixel is. Without it the modifier leaves the drag unconstrained and warns once                 |

### `SnapToGridModifier.configure(options)`

| Option | Type                                 | Description                                                                                                                                                                                                     |
| ------ | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `snap` | `(samplePosition: number) => number` | Snaps an absolute timeline position, in samples of the view, and returns the snapped one: the function of `useSnapFunction`, or your own. One that returns its argument moves nothing. Keep its identity stable |
| `axis` | `TimelineAxis`                       | Where the clips are drawn (`useTimelineAxis()`). The samples of `snap` are at `axis.sampleRate`. Required: without it the clip does not snap, and the modifier warns once                                       |

## See Also

- [Beats & Bars](/docs/react/guides/beats-and-bars) — Musical timescale with `ClipInteractionProvider`
- [Annotations guide](/docs/react/guides/annotations) — the annotation boxes and the drag of their edges
- [LLM API Reference](/docs/llm-reference) — Complete TypeScript interfaces
