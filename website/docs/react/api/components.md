---
sidebar_position: 2
description: 'React component API reference for the waveform view (roots, parts, ready-made compositions), buttons, controls, and playhead components'
---

# Components

Pre-built React components for building audio applications.

## Import

```tsx
import {
  PlayPauseButton,
  StopButton,
  // ... other components
} from '@waveform-playlist/browser';
import { Waveform } from '@waveform-playlist/browser/web-audio';
```

## Which Provider Each Control Needs

The controls on this page read the nearest playlist provider. The controls that work under either provider are exports of `@waveform-playlist/browser`; those of one provider come from its entry (`@waveform-playlist/browser/web-audio`, `@waveform-playlist/browser/media-element`, and `ExportWavButton` from `@waveform-playlist/browser/tone`), except the three annotation checkboxes and `DownloadAnnotationsButton`, which are exports of `@waveform-playlist/annotations`.

| Works under                 | Components                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Either provider             | `PlayPauseButton`, `StopButton`, `RewindButton`, `FastForwardButton`, `SkipBackwardButton`, `SkipForwardButton`, `ClearAllButton`, `AudioPosition`, `TimeFormatSelect`, `SelectionTimeInputs`, `AutomaticScrollCheckbox`, `AnnotationList` (it draws nothing without `<AnnotationProvider>`), `KeyboardShortcuts` (its `clipSplitting` and `undo` act under `WebAudioProvider` only), and, from `@waveform-playlist/annotations`, `ContinuousPlayCheckbox`, `LinkEndpointsCheckbox`, `EditableCheckbox` and `DownloadAnnotationsButton` |
| `MediaElementProvider` only | `PlaybackRateSelect`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `WebAudioProvider` only     | `LoopButton`, `SetLoopRegionButton`, `ZoomInButton`, `ZoomOutButton`, `MasterVolumeControl`, `ExportWavButton`, and, among the children of `<WaveformTrackControls>`, `DefaultTrackControls` and the [track control pieces](#track-controls)                                                                                                                                                                                                                                                                                            |

A control under a provider that does not serve it throws when it renders, also when a provider of the right kind is further out. The message names the hook and both providers, for example: "useLoop needs WebAudioProvider, and the nearest playlist provider here is MediaElementProvider, which does not provide it".

## The View: Roots, Parts and Ready-Made Compositions

The waveform view is composed. Each thing it draws is a component, a **part**, and it is drawn because it is rendered inside a **root**. Three ready-made compositions cover the common cases. The guide is [Composing the View](/docs/react/guides/composing-the-view).

```tsx
import {
  WaveformTimescale,
  WaveformTracks,
  WaveformClipHeaders,
  WaveformFades,
  WaveformGrid,
  WaveformAnnotationBoxes,
  WaveformSelection,
  WaveformPlayhead,
  WaveformViewOptions,
  AnnotationList,
} from '@waveform-playlist/browser';
import {
  Waveform,
  WaveformEditor,
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
  WaveformRecordingPreview,
} from '@waveform-playlist/browser/web-audio';
import {
  MediaElementWaveform,
  MediaElementWaveformRoot,
} from '@waveform-playlist/browser/media-element';
```

The roots, the parts and the three ready-made compositions take no option for row height or bar style. Those are set with [`<WaveformViewOptions>`](#waveformviewoptions).

### Waveform

The multitrack view, ready-made: the timescale, the loop region, the track controls (a 200 px column), the tracks, the annotation boxes, the selection and the playhead, with the annotation text list below when there are annotations.

```tsx
const createAdapter = useToneAdapter();
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  <Waveform />
</WebAudioProvider>;
```

`arrangement` comes from `useCreateArrangement` (see [Loading Audio](/docs/react/guides/loading-audio)).

It renders this composition:

```tsx
<WaveformRoot className={className}>
  <WaveformTimescale />
  <WaveformLoopRegion />
  <WaveformTrackControls />
  <WaveformTracks />
  <WaveformAnnotationBoxes />
  <WaveformSelection />
  <WaveformPlayhead />
</WaveformRoot>
<AnnotationList />
```

The two annotation components draw nothing while the playlist has no annotations.

| Prop              | Type     | Default          | Description                                                                                                    |
| ----------------- | -------- | ---------------- | -------------------------------------------------------------------------------------------------------------- |
| `className`       | `string` | -                | Class of the view's outermost element                                                                          |
| `aria-label`      | `string` | `'Audio editor'` | The spoken name of the view, a `role="group"` (see [WaveformRoot](#waveformroot-and-mediaelementwaveformroot)) |
| `aria-labelledby` | `string` | -                | The id of an element that names the view, a heading for example; it wins over `aria-label`                     |

What the view is made of is not an option of `Waveform`. To leave a part out, give a part an option (a label for the annotation boxes, a height or action buttons for the annotation list), set the width of the controls column or add your own element, write the composition yourself with `WaveformRoot`.

Whether clips can be dragged and trimmed, how a pointer snaps and whether the parts are set up for touch are not props either. Wrap the view in `ClipInteractionProvider`, or, with your own `DragDropProvider`, in `ClipInteractionOptions` (from `@waveform-playlist/browser`; `snap` and `touchOptimized` work under `MediaElementProvider` too):

| `ClipInteractionOptions` prop | Type                     | Default                                               | Description                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------- | ------------------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`                     | `boolean`                | inherited, `false` at the top                         | Clips below can be dragged and trimmed                                                                                                                                                                                                                                                                                                                                                      |
| `touchOptimized`              | `boolean`                | inherited, `false` at the top                         | Clips below get 24px trim handles instead of 8px, and a touch on an annotation's edge must be held 250 ms and then moved more than 3 px. A swipe on a clip's header, a trim handle, an annotation's edge or a track's grip may scroll. Clips and grips wait for the hold under `ClipInteractionProvider`, or with `useDragSensors({ touchOptimized: true })` on your own `DragDropProvider` |
| `snap`                        | `SnapTo \| SnapFunction` | inherited, `'off'` at the top                         | The snap of drawn selections, seek clicks and annotation edges below, and the one a `ClipInteractionProvider` below uses when it has no `snap` of its own ([Beats & Bars](/docs/react/guides/beats-and-bars#snap-to-grid))                                                                                                                                                                  |
| `shortcuts`                   | `ClipShortcutMap`        | inherited, core's `DEFAULT_CLIP_SHORTCUTS` at the top | Keys of a focused clip in place of the defaults ([Editing Clips](/docs/react/guides/editing-clips#keyboard))                                                                                                                                                                                                                                                                                |

See [Custom Drag Setup](/docs/react/guides/custom-drag-setup#clipinteractionoptions).

### WaveformEditor

`Waveform` with clip headers and fade curves: its tracks part holds `<WaveformClipHeaders />` and `<WaveformFades />`, and no `<WaveformGrid />` (no ready-made composition draws the grid: [compose the view](/docs/react/guides/composing-the-view#a-composition) for one). Same props as `Waveform` (`WaveformEditorProps`). Inside a `ClipInteractionProvider` the header is what a clip is dragged by, and the trim handles come with it. The panel `<ClipControls />` is then below the tracks: it moves, trims and removes the selected clip without a drag.

```tsx
<ClipInteractionProvider>
  <WaveformEditor />
</ClipInteractionProvider>
```

### ClipControls

From `@waveform-playlist/browser/web-audio`. The panel of the selected clip: its name, fields for its start and length, a button for each step and one that removes it. `<WaveformEditor>` draws it; in a view of your own, place it under the same `ClipInteractionProvider` as the view, whose `snap` is the step. See [Editing Clips](/docs/react/guides/editing-clips#the-clip-panel).

| Prop   | Type                        | Default | Description                                                                       |
| ------ | --------------------------- | ------- | --------------------------------------------------------------------------------- |
| `text` | `Partial<ClipControlsText>` | English | The words of the panel (type from core); one left out or blank is the English one |

### MediaElementWaveform

The view of `MediaElementProvider`, ready-made: the timescale, the one track, the annotation boxes, the selection and the playhead, with the annotation text list below when there are annotations.

```tsx
<MediaElementProvider track={track}>
  <MediaElementWaveform />
</MediaElementProvider>
```

It renders this composition:

```tsx
<MediaElementWaveformRoot className={className}>
  <WaveformTimescale />
  <WaveformTracks />
  <WaveformAnnotationBoxes />
  <WaveformSelection />
  <WaveformPlayhead />
</MediaElementWaveformRoot>
<AnnotationList />
```

| Prop        | Type     | Default | Description                           |
| ----------- | -------- | ------- | ------------------------------------- |
| `className` | `string` | -       | Class of the view's outermost element |

Whether annotations can be edited and whether a dragged edge takes its neighbour along are options of the provider (`annotationList`, [`useAnnotationOptions()`](/docs/react/api/hooks#useannotationoptions)), not props of the view.

### WaveformRoot and MediaElementWaveformRoot

The frame of the view: the scrolling area, the timescale strip above it and the controls column beside it. A root sorts its children into those places by the type of the element; a child that is not a part is drawn in the scrolling tracks area, in the order written.

`WaveformRoot` needs `WebAudioProvider`; `MediaElementWaveformRoot` needs `MediaElementProvider`. Each throws under the other provider.

| Prop              | Type        | Description                                                                                              |
| ----------------- | ----------- | -------------------------------------------------------------------------------------------------------- |
| `className`       | `string`    | Class of the view's outermost element                                                                    |
| `aria-label`      | `string`    | `WaveformRoot` only: the spoken name of the view (default `Audio editor`, core's `DEFAULT_EDITOR_LABEL`) |
| `aria-labelledby` | `string`    | `WaveformRoot` only: the id of an element that names the view; it wins over `aria-label`                 |
| `children`        | `ReactNode` | The parts, and anything else to draw over the tracks                                                     |

The outermost element of `WaveformRoot` is a `role="group"` with that name, around the track controls and the timeline's region, as `<daw-editor>` is. Give each view on a page its own name. `MediaElementWaveformRoot` is no group: its view is the timeline's region with nothing beside it. What only draws (the canvases of waveforms, piano rolls and spectrograms, the ruler, the icons beside the volume slider) is hidden from assistive technology.

A press on the tracks area or on the ruler seeks or starts a selection drag; under `WaveformRoot` its release, of a click or a drag, also selects the track that was pressed (a press on the ruler is on none). A press that ends without a release (the window loses the focus, the browser takes the pointer) changes nothing. The times snap with the `snap` of a `ClipInteractionOptions` or `ClipInteractionProvider` above.

### Parts

| Part                       | Draws                                                                      | Props                                             | Provider           |
| -------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------- | ------------------ |
| `WaveformTimescale`        | the time ruler, in a strip above the tracks                                | `renderTick`, `labelCharWidth`, `height`          | either             |
| `WaveformLoopRegion`       | the draggable loop region, in the same strip; nothing while looping is off | none                                              | `WebAudioProvider` |
| `WaveformTrackControls`    | the column of track controls, left of the scrolling area                   | `width`; children: the control panel of one track | `WebAudioProvider` |
| `WaveformTracks`           | the track rows with their clips                                            | `gainScaled`; children: the four parts below      | either             |
| `WaveformClipHeaders`      | a header on every clip                                                     | none                                              | either             |
| `WaveformFades`            | each clip's fade-in and fade-out curves                                    | none                                              | either             |
| `WaveformGrid`             | the timeline grid under the track rows, at the ruler's ticks               | none                                              | `WebAudioProvider` |
| `WaveformRecordingPreview` | the take being recorded, in its track                                      | `recordingState`                                  | `WebAudioProvider` |
| `WaveformAnnotationBoxes`  | the row of annotation boxes, with the drag of their edges and their keys   | `getLabel`, `height`, `aria-label`                | either             |
| `WaveformSelection`        | the highlighted selection; nothing for a collapsed selection               | none                                              | either             |
| `WaveformPlayhead`         | the playhead                                                               | `renderPlayhead`                                  | either             |

#### WaveformTimescale

| Prop         | Type                                                  | Default | Description                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------ | ----------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `renderTick` | `(label: string, pixelPosition: number) => ReactNode` | -       | Custom tick label. `label` is already formatted for the scale mode: `m:ss` (`h:mm:ss` from an hour, decimals when the minor step has a fraction) in the temporal scale, the bar number or `bar.beat` in beats mode. Called for the labelled ticks of the visible part only. Decorative: it is drawn inside the timescale's `aria-hidden` wrapper, so it must not be focusable or interactive |
| `height`     | `number`                                              | `30`    | Height in pixels of the timescale strip, cut to whole pixels; one below 1 once cut, above 2147483647, `Infinity` or `NaN` draws 30 (core's `DEFAULT_TIMESCALE_HEIGHT`), with a development warning. The root reads it from the element, as it reads the `width` of the controls part, so it must be on the part itself                                                                       |

The timescale computes and draws its ticks and labels for the visible part only. Labels are spaced by the label font (0.75rem at the page's root font size), so larger text gives fewer labels. The colours are the theme's `timeColor` and, for minor ticks and labels, `timeMinorTickColor` and `timeMinorLabelColor` ([Theming](/docs/react/guides/theming)).

The strip exists when a root has a `WaveformTimescale` or a `WaveformLoopRegion`. The first `WaveformTimescale` among the root's children decides its height; a strip that holds only a `WaveformLoopRegion` is 30 px tall. A `height` that cannot be drawn (below 1 once cut to whole pixels, above 2147483647, not a finite number) is replaced by 30, with one warning in development; to have no timescale, leave the part out.

#### WaveformTrackControls

| Prop       | Type        | Default                    | Description                                                                                                                                                          |
| ---------- | ----------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `width`    | `number`    | `200`                      | Width of the controls column in pixels. The root reads it from the element, so it must be on the part itself                                                         |
| `children` | `ReactNode` | `<DefaultTrackControls />` | The control panel of ONE track. The part renders it once per track, each copy inside that track's context, which `useTrack()` and the [pieces](#track-controls) read |

```tsx
<WaveformTrackControls width={180}>
  <DefaultTrackControls />
  <TrackRemoveButton onRemove={removeTrack} />
  <TrackReorderGrip />
</WaveformTrackControls>
```

Each track has a slot in the column: as wide as the column and as tall as the track's row, with `overflow: hidden`. A click anywhere in a slot selects the track, on any control in it, and so does focus on a control or a change of its value. The slot is a `role="group"` named after the track, with `aria-current="true"` on the selected one, which also has [a mark](/docs/react/guides/theming#the-selected-track). Inside the slot, the element that holds the panel has `data-track-controls="<track id>"`.

The part compares its children with the ones of the previous render (element types, keys and props; `children` recursively, `style` one level deep) and keeps the previous ones while they are equal. Children written inline therefore do not render the panels when the composing component renders, as long as their props keep their identity. A function or an object written inline as a prop (other than `style`) makes every panel render each time.

Under `MediaElementWaveformRoot` it draws nothing.

#### WaveformTracks

| Prop         | Type        | Default   | Description                                                                                                                                                                         |
| ------------ | ----------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gainScaled` | `boolean`   | `false`   | Draw each clip's waveform scaled by its `gain` (clamped to the channel height), so clips levelled with clip gain look the way they sound. Draw-time only: peaks are not regenerated |
| `clipLabel`  | `string`    | `'Clips'` | The spoken name of the list of clips, which is there while clips can be dragged                                                                                                     |
| `children`   | `ReactNode` | -         | `WaveformClipHeaders`, `WaveformFades`, `WaveformGrid`, `WaveformRecordingPreview`. Nothing else is rendered from here                                                              |

`WaveformClipHeaders`, `WaveformFades`, `WaveformGrid` and `WaveformRecordingPreview` are markers: `WaveformTracks` and the root read them from its children, and they draw nothing anywhere else. A header shows the clip's `name`, else its track's name, else the untitled word (`<WaveformViewOptions untitledTrack>`, default `Untitled`), as `<daw-editor clip-headers>` does; a name that is empty or only whitespace counts as none. With clip interaction enabled, the header is what a clip is dragged by, and the trim handles come with it. Under `MediaElementProvider` the header shows the track's `name` (the untitled word without one), and nothing supports dragging the clip: leave clip interaction off above that provider.

```tsx
<WaveformTracks gainScaled>
  <WaveformClipHeaders />
  {showFades ? <WaveformFades /> : null}
</WaveformTracks>
```

`WaveformGrid` draws the timeline grid under the rows, as wide as the timeline and as tall as the rows (with no track, `<WaveformViewOptions emptyTracksHeight>`): a 1 px line at every tick of the ruler the view draws, the time ruler or, under a `BeatsAndBarsProvider` in beats mode, the beats ruler, with a stripe on every other beat where a beat is 12 px or more and under 512 px. Nothing while that provider has no tempo. While it is drawn each row is transparent, each clip keeps the colour its row has without the grid, and a selected row takes the theme's `gridSelectedTrackBackground`. Colours: `gridMajorLineColor`, `gridMinorLineColor`, `gridHighlightColor` ([Theming](/docs/react/guides/theming#the-timeline-grid)); in forced colours `GrayText` lines, the minor ones dashed, no stripes. It is `aria-hidden` and takes no pointer events. Under `MediaElementProvider` it draws nothing, with a development warning. `<daw-editor grid>` draws the same grid.

#### WaveformRecordingPreview

| Prop             | Type                     | Description                                                                                                            |
| ---------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `recordingState` | `WaveformRecordingState` | The take: `isRecording`, `trackId`, `startSample`, `progress` (from `useIntegratedRecording` / `useRecording`), `bits` |

It only draws the take. While it runs, the take's track plays muted (the mixer shows it muted and its `<TrackMuteButton />` is unavailable until the take ends). See the [Recording guide](/docs/react/guides/recording).

#### WaveformAnnotationBoxes

The row of annotation boxes, under either root. It needs the `AnnotationProvider` of `@waveform-playlist/annotations` and draws nothing without it or without annotations.

| Prop         | Type                      | Default             | Description                                                                                                                                                          |
| ------------ | ------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getLabel`   | `GetAnnotationBoxLabelFn` | the annotation's id | Label of a box, from the annotation and its index. Pass a function that keeps its identity (defined outside the component, or memoized): a new one renders every box |
| `height`     | `number`                  | `32`                | Height of the row in whole pixels (core's `DEFAULT_ANNOTATION_LANE_HEIGHT`, as `<daw-annotation-track height>`)                                                      |
| `aria-label` | `string`                  | `'Annotations'`     | The name of the row, a listbox (core's `DEFAULT_ANNOTATION_WIDGET_LABEL`)                                                                                            |

A click on a box, on the ends where its edge handles lie too, selects its annotation (`activeAnnotationId`) and plays it from its start; with continuous play off, playback ends where the annotation ends. The selected box has the active look. The box the playhead is in while playing, or the cursor while paused (`playingAnnotationId`), has `aria-current="true"` and, when it is not the selected one, a lighter background (theme key `annotationBoxPlayingBackground`, optional).

The row is a `listbox` and each box an `option` (`aria-selected`, named by its label and time range), one Tab stop. While a box has focus, the arrow keys, Home and End move the selection and focus, Enter plays the focused annotation, Escape deselects, and while `editable` is on `[` `]` `Shift+[` `Shift+]` move the selected annotation's edges. The keys are remapped with the provider's `annotationList.shortcuts`. A focused box shows the browser's focus ring, inside the box; the edge handles are not focusable. See [Keyboard](/docs/react/guides/annotations#keyboard).

The part has its own `DragDropProvider` around the row and wires the drag of the edges itself. An edge can be dragged while the provider's `editable` option is on; whether it takes the edge it touches along is the provider's `linkEndpoints` option. The moves are shown as they happen and the provider's annotation store is written once, on release: the `start` and `end` of the annotations the drag touched, found by id in the store's list as it is then. A drag ends and writes nothing when your app removes its annotation, renames it or gives it other times meanwhile, and when the tempo or the zoom changes, `editable` is switched off, the engine leaves or the page hides the box (see [Changes During an Edge Drag](/docs/react/guides/annotations#changes-during-an-edge-drag)). Under the multitrack view an edge has no end but the limit of an annotation's times (it stops at the last time below 2^22 s): it can be dragged past the end of the audio, and the view widens to it. Under `<MediaElementWaveform />` it ends with the audio. A `DragDropProvider` of your own above the view, `ClipInteractionProvider` included, does not receive the drag of an annotation edge.

The drag starts once the pointer has moved more than 3 px along the timeline (core's `DRAG_THRESHOLD`). With `touchOptimized` on a `ClipInteractionOptions` or `ClipInteractionProvider` above, a touch must be held 250 ms first. A dragged edge snaps with the `snap` of the same component above.

The border of a box that is not active is the theme's `annotationBoxBorder`. See the [Annotations guide](/docs/react/guides/annotations).

#### WaveformPlayhead

| Prop             | Type                     | Description                                              |
| ---------------- | ------------------------ | -------------------------------------------------------- |
| `renderPlayhead` | `RenderPlayheadFunction` | Custom playhead. See [Custom Playhead](#custom-playhead) |

The playhead is always drawn: while playing, paused and at rest, with a range selected or not. It takes no clicks.

### WaveformViewOptions

Sets the options that only affect how a view draws, and the word for a track with no name, for every root below it, under either provider. It draws nothing itself. It may sit below the provider, above it, or above several providers; the roots, the parts and the ready-made compositions take none of these options.

It goes above a root, not inside one. A root reads the options above itself: a `<WaveformViewOptions>` among a root's children does nothing for that root, the parts inside it are not recognised (they count as wrapped in a component), and a development build warns once.

```tsx
import { WaveformViewOptions } from '@waveform-playlist/browser';
import { WebAudioProvider, Waveform } from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';

const createAdapter = useToneAdapter();

<WaveformViewOptions waveHeight={100} barWidth={3} barGap={1} roundedBars>
  <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
    <Waveform />
  </WebAudioProvider>
</WaveformViewOptions>;
```

| Prop                | Type        | Default      | Description                                                                                                                                                                                                             |
| ------------------- | ----------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `waveHeight`        | `number`    | `100`        | Height in pixels of one channel of a track                                                                                                                                                                              |
| `barWidth`          | `number`    | `1`          | Width in pixels of a waveform bar                                                                                                                                                                                       |
| `barGap`            | `number`    | `0`          | Space in pixels between two bars                                                                                                                                                                                        |
| `roundedBars`       | `boolean`   | `false`      | Draw bars with rounded caps (radius `barWidth / 2`). Most visible with `barWidth` of 3 or more and a `barGap` above 0                                                                                                   |
| `progressBarWidth`  | `number`    | `1`          | Width in pixels of the playhead line                                                                                                                                                                                    |
| `untitledTrack`     | `string`    | `'Untitled'` | The word shown and spoken for a track whose name is empty or only whitespace: by every track control piece (`useTrack().name`: `Untitled`, `Mute, Untitled`) and in the header of a clip with no name of its own        |
| `emptyTracksHeight` | `number`    | `200`        | Height in pixels of the tracks area while the view has no track, with or without `<WaveformGrid />`; `0` draws no area (core's `DEFAULT_EMPTY_TRACKS_HEIGHT`, the default `min-height` of `<daw-editor>`'s scroll area) |
| `timelineLabel`     | `string`    | `'Timeline'` | The spoken name of the view's scroll area, a `role="region"` (a landmark). Give each view on a page its own name                                                                                                        |
| `children`          | `ReactNode` | -            | The tree the options apply to                                                                                                                                                                                           |

The type is `WaveformViewOptionsProps`.

**Inheritance.** A prop that is left out is taken from the `<WaveformViewOptions>` above, and from the defaults when there is none. `0` and `false` are values, not "left out". Nest one to change a single option for part of the tree. A nested one cannot return an option to its default or to its derived value, because a prop left out inherits: with `progressBarWidth={7}` outside and `barWidth={4}` inside, the playhead stays 7 px wide. Write the value you want.

```tsx
<WaveformViewOptions waveHeight={100} barWidth={2} barGap={1}>
  <MediaElementProvider track={first}>
    <MediaElementWaveform />
  </MediaElementProvider>
  {/* this player: 60 px rows, the bar style from above */}
  <WaveformViewOptions waveHeight={60}>
    <MediaElementProvider track={second}>
      <MediaElementWaveform />
    </MediaElementProvider>
  </WaveformViewOptions>
</WaveformViewOptions>
```

**Values that cannot be drawn** are corrected by the root, with one warning per message in development:

- a `waveHeight` is cut to whole pixels (80.9 draws 80); one that is then below 1 or above 2147483647, or is not a finite number, is replaced by the default, 100;
- a `barWidth` that is not a finite number above 0 (0, a negative number, `NaN`, `Infinity`) is replaced by the default, 1;
- a `barGap` that is not a finite number of 0 or more (a negative number, `NaN`, `Infinity`) is replaced by the default, 0;
- a `progressBarWidth` that is not a finite number above 0 is replaced by 1. To draw no playhead, leave `<WaveformPlayhead>` out;
- an `emptyTracksHeight` is cut to whole pixels; one that is then below 0 or above 2147483647, or is not a finite number, is replaced by the default, 200.

A value given as text (from plain JavaScript) is read by HTML's rules, as `<daw-editor>` reads its attributes: `waveHeight="40px"` is 40 and `"64.9"` is 64 (the integer rules of `<canvas height>`), `barWidth="1.5px"` is 1.5 (the float rules); text that does not start with a number is replaced by the default, with the warning. The same holds for `<WaveformTimescale height>` and `<WaveformAnnotationBoxes height>`.

These are the rules `<daw-editor>` draws its `wave-height`, `bar-width` and `bar-gap` with (whole pixels from 1 to core's `MAX_PIXELS`, `isValidBarWidth`, `isValidBarGap`; core's `numberUnder` for text). A `barWidth + barGap` under 1 is drawn: the next bar is one pixel on (core's `barStep`).

An `untitledTrack` that is empty or only whitespace keeps `Untitled`; one that is not a string keeps it, with a warning in development; `null` counts as not given. It is the word `<daw-editor>` takes as `trackControlStrings.untitledTrack`, which resolves it the same way (dawcore's warning is not limited to development).

**The scroll area.** Each view's scroll area is a region named by `timelineLabel` (core's `DEFAULT_TIMELINE_LABEL`, `Timeline`, for an empty or blank text; one that is not a string keeps it, with a warning in development). It is a Tab stop (`tabindex="0"`) while its content is wider than it, and `tabindex="-1"` while everything fits (core's `timelineTabIndex`, given the width only: the area does not scroll vertically). Tab reaches it in every browser; the arrow keys scroll it, checked in Chromium and Firefox. The browser draws its own focus ring on it. A region is a landmark, and two with one name cannot be told apart in a screen reader's list of landmarks: on a page with several views, put a `<WaveformViewOptions timelineLabel>` around each root. `<daw-editor timeline-label>` names the editor's scroll area the same way.

`null` for an option means "left out".

**Reading the values.** A component drawn inside a root reads the resolved `waveHeight`, `barWidth`, `barGap`, `roundedBars` and `progressBarWidth` with `useWaveformViewInfo()` from `@waveform-playlist/ui-components`. `useAudioSettings()` does not have them.

`mono` and `theme` stay on the provider: the provider computes the peaks with `mono`, and the theme is also read by controls drawn outside a view.

**The length of the timeline is not an option.** `WaveformRoot` (so `<Waveform />` and `<WaveformEditor />`) always fills its scroll container and has no end: it is drawn one to two container widths past the further of the visible right edge and the playhead, in steps of one container width, and at least to the end of the furthest annotation (an empty timeline is at least 60 s). Only the scroll range grows, never what is on screen, and scrolling back left shrinks only what is off screen. `MediaElementWaveformRoot` is as long as its audio.

### Where a Part Must Be

- A part is a child of its root, or of a fragment in it. A part wrapped in your own component is not recognised: a wrapped `WaveformTimescale` or `WaveformTrackControls` is drawn in the tracks area, a wrapped `WaveformClipHeaders` does nothing.
- One `WaveformTracks` per root, as the root's own child.
- `WaveformTimescale`, `WaveformLoopRegion`, `WaveformTrackControls`, `WaveformTracks` and `WaveformAnnotationBoxes` throw outside a root ("The timescale must be rendered inside the waveform root").
- In development a part that is not where it can work says so once in the console. It does not throw.

The full list is in [Composing the View](/docs/react/guides/composing-the-view#where-a-part-must-be).

### AnnotationList

The annotation text list, under either provider. It is not a part of a root: render it anywhere under the provider (below the view, in a sidebar, more than once). It reads the annotations, the selected annotation, the playing one and the three annotation options from the provider, and writes its text, id and action-button edits to the provider's annotation store (`annotationStore`), each to its annotation found by id. Without a store the provider has no annotations, and the list draws nothing.

```tsx
<AnnotationList height={300} actions={annotationActions} scrollActivePosition="start" />
```

| Prop                    | Type                                             | Default         | Description                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------- | ------------------------------------------------ | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `height`                | `number`                                         | -               | Height of the list in pixels. Without it the list is at most 200 px high                                                                                                                                                                                                                                                                                             |
| `actions`               | `AnnotationAction[]`                             | -               | Buttons shown on each row while the provider's `editable` option is on. An action is called with the annotation, its index, the annotations and `{ linkEndpoints, continuousPlay }` as the provider has them. A held Enter runs it once, unless the action has `repeats: true`. Pass an array that keeps its identity: a new one renders every row                   |
| `scrollActivePosition`  | `ScrollLogicalPosition \| 'none'`                | `'center'`      | Where a row is put when the list scrolls to it: the selected row when the selection changes, the playing row when playback moves to it. `'none'`: the list follows neither                                                                                                                                                                                           |
| `scrollActiveContainer` | `'nearest' \| 'all'`                             | `'nearest'`     | Which containers scroll: only the list, or the page too                                                                                                                                                                                                                                                                                                              |
| `children`              | `(item: RenderAnnotationItemProps) => ReactNode` | -               | Draws a row in place of the default one. Called with `{ annotation, index, isActive, isPlaying, onClick, formatTime, fieldTabIndex }` (`isActive`: selected; `isPlaying`: the playhead is in it while playing; `fieldTabIndex`: the `tabIndex` for each button or field of the row). Define it outside the component or memoize it: a new function renders every row |
| `aria-label`            | `string`                                         | `'Annotations'` | The name of the list, a grid (core's `DEFAULT_ANNOTATION_WIDGET_LABEL`)                                                                                                                                                                                                                                                                                              |

- It draws nothing while there are no annotations.
- It needs the `AnnotationProvider` of `@waveform-playlist/annotations`. Without it the list draws nothing, and a development build warns once in the console.
- A click on a row selects the annotation and plays it from its start, as a click on its box does. In the default row a click in a field that is being edited, or on an action button, does not.
- The list is a `grid`, one Tab stop: each annotation is a `row` holding one `gridcell`, the element that takes focus. While a row has focus the keys of the box row work there too; F2 moves focus into the row's fields, buttons and links, and Escape (or Enter in a text field of the default row) back to the row; Escape cancels a field's edit, Enter keeps it. See [Keyboard](/docs/react/guides/annotations#keyboard).
- The cell of the playing annotation's row has `aria-current="true"` (with a custom row, the cell around it has) and, when it is not the selected row, a lighter look (theme key `annotationTextItemPlayingBackground`, optional).
- While `editable` is on, the text and the id of a default row can be edited in place. An empty id and an id another annotation has are not accepted: the field shows the stored id again.

See the [Annotations guide](/docs/react/guides/annotations#annotationlist).

---

## Custom Playhead

Replace the default playhead with a custom component: pass `renderPlayhead` to `<WaveformPlayhead>` in your composition.

### PlayheadProps

The render function receives these props, under either provider:

```typescript
interface PlayheadProps {
  /** Position in pixels from left edge (valid while not playing) */
  position: number;
  /** Playhead color from theme (default: #ff0000) */
  color?: string;
  /** The theme's playheadEdgeColor: the edge on each side of the line. Unset: black or white, by color */
  edgeColor?: string;
  /** Whether audio is currently playing */
  isPlaying: boolean;
  /**
   * The time to draw the playhead at, in seconds. The provider keeps it current
   * on every frame of playback, and on a seek, a pause, a stop and the end
   * of playback. Under WebAudioProvider it is the audible time while playing
   * (raw minus output latency and look-ahead); under MediaElementProvider it
   * is the same ref as usePlaybackRefs().currentTimeRef.
   */
  visualTimeRef: React.RefObject<number>;
  /** For converting time to pixels: (time * sampleRate) / samplesPerPixel */
  samplesPerPixel: number;
  sampleRate: number;
}
```

`position` is enough for a playhead that only needs to be right while stopped. To move during playback, read `visualTimeRef.current` in your own animation frame while `isPlaying` is true, as `PlayheadWithMarker` does.

The raw playback position is not a prop: a playhead that needs it reads `currentTimeRef` from [`usePlaybackRefs()`](/docs/react/api/hooks#useplaybackrefs), under either provider. Engine values are not props either. A playhead for `WebAudioProvider` that needs one calls [`useEngineRefs()`](/docs/react/api/hooks#useenginerefs); the function passed as `renderPlayhead` may call hooks, the same ones on every render (or return your own component: `(props) => <MyPlayhead {...props} />`). A custom playhead stays mounted, also while a range is selected, so it keeps the state it holds. Give it `pointer-events: none`, so that a click or a drag on it reaches the waveform.

### Built-in Playhead Components

Import pre-built playhead variants:

```tsx
import { Playhead, PlayheadWithMarker } from '@waveform-playlist/ui-components';
```

#### Playhead

A 2 px vertical line at `position`, in the theme's `playheadColor` with a 1 px edge on each side (`playheadEdgeColor`), placed again on each render on the nearest whole screen pixel. It is not the line `<WaveformPlayhead />` draws without `renderPlayhead`: that one is `progressBarWidth` wide (by default 1 px), moved by the provider's animation loop on every frame during playback and placed after each render at rest. To draw `Playhead` instead:

```tsx
<WaveformPlayhead renderPlayhead={(props) => <Playhead {...props} />} />
```

#### PlayheadWithMarker

A playhead with a triangle marker at the top, positioned to sit in the timescale area. Its line has the same edge as `Playhead`'s; the triangle has none:

```tsx
<WaveformRoot>
  <WaveformTimescale />
  <WaveformLoopRegion />
  <WaveformTrackControls />
  <WaveformTracks />
  <WaveformSelection />
  <WaveformPlayhead renderPlayhead={(props) => <PlayheadWithMarker {...props} />} />
</WaveformRoot>
```

### Custom Playhead Example

Create your own playhead component:

```tsx
import { useLayoutEffect, useRef } from 'react';
import styled from 'styled-components';
import {
  playheadEdgeCss,
  snapToDevicePixel,
  snapWidthToDevicePixel,
} from '@waveform-playlist/core';
import { type PlayheadProps, useDevicePixelRatio } from '@waveform-playlist/ui-components';

const LINE_WIDTH = 3;

const CustomPlayheadLine = styled.div<{ $color: string; $edgeColor?: string }>`
  position: absolute;
  top: 0;
  left: 0;
  width: ${LINE_WIDTH}px;
  height: 100%;
  background: ${(props) => props.$color};
  box-shadow: 0 0 8px 2px ${(props) => props.$color};
  z-index: 100;
  pointer-events: none;
  will-change: transform;
  ${(props) => playheadEdgeCss(props.$color, props.$edgeColor)}
`;

const GlowingPlayhead = ({ position, color = '#ff0000', edgeColor }: PlayheadProps) => {
  const lineRef = useRef<HTMLDivElement>(null);
  const devicePixelRatio = useDevicePixelRatio(); // window.devicePixelRatio, kept current

  // On whole screen pixels, or the line and its edge are blurred
  useLayoutEffect(() => {
    if (!lineRef.current) return;
    const x = snapToDevicePixel(position, devicePixelRatio);
    lineRef.current.style.transform = `translate3d(${x}px, 0, 0)`;
    lineRef.current.style.width = `${snapWidthToDevicePixel(LINE_WIDTH, devicePixelRatio)}px`;
  }, [position, devicePixelRatio]);

  return <CustomPlayheadLine ref={lineRef} $color={color} $edgeColor={edgeColor} />;
};

// Usage
<WaveformPlayhead renderPlayhead={(props) => <GlowingPlayhead {...props} />} />;
```

This line is placed on each render, so it is right while stopped; `PlayheadProps` above says how to move it during playback.

Your own line has no edge unless you draw one:

- **In a CSS rule**, nest `playheadEdgeCss(color, edgeColor)` from `@waveform-playlist/core` in the line's own rule, as above. It draws both sides with the line's `::before` and `::after`, and none in print and in forced colours. The line must be positioned (`position: absolute`, for example): the sides are placed against it.
- **Inline**, it cannot be used, since it is not a list of declarations: take the colour, `edgeColor || playheadEdgeColor(color)`, and draw the sides yourself.

The edge is sharp only when the line is on whole screen pixels. Give its position to `snapToDevicePixel` and its width to `snapWidthToDevicePixel`, both with `window.devicePixelRatio`. Write the two in a layout effect, as above, when the page is rendered on a server: the server does not know the ratio, and hydration keeps the server's style.

### Performance Tips

- Use `transform: translate3d()` for GPU-accelerated positioning
- Add `will-change: transform` for smooth animation
- Set `pointer-events: none` to prevent interference with track interactions

---

## Playback Buttons

### PlayPauseButton

One button for Play and Pause. Its label names what a press does: "Play" while stopped or paused, "Pause" while playing (no `aria-pressed`). A press while not playing starts playback from the cursor, or plays the highlighted selection; a press while playing pauses.

```tsx
<PlayPauseButton />
<PlayPauseButton playLabel="Lecture" pauseLabel="Pause" />
```

**Props:**

- `playLabel` (default `'Play'`): the label while stopped or paused
- `pauseLabel` (default `'Pause'`): the label while playing, and while a play waits (`useIsPlaying().isStarting`)
- `stopLabel` (default `'Stop'`): the label while a take is recorded
- `className`

**Behavior:**

- While a play waits for the audio context, a press cancels it
- Unavailable (`aria-disabled`, focus kept) while not playing and `useIsPlaying().canPlay` is false: under `WebAudioProvider`, before the first ready. Otherwise focus stays on it after a click: Space or Enter presses it again and toggles playback
- With a selection highlighted (and, under `WebAudioProvider`, looping off) a press plays the selection and stops at its end. If the cursor is inside the selection, it resumes from the cursor
- Otherwise it plays from the cursor
- While a take is recorded its label is `stopLabel`: a press ends and saves the take and stops playback, as the Stop button does. A take cannot be paused
- Works the same way under `MediaElementProvider`, which has no loop

### StopButton

Stops playback and returns the cursor to where the last play started.

```tsx
<StopButton />
```

**Behavior:**

- Available while playing, while paused and while a play waits to start, under both providers; unavailable (`aria-disabled="true"`) while stopped
- Available while a take runs: a press ends and saves the take and stops playback, and the cursor returns to where the take began
- After a pause, Stop returns the cursor to where the paused play started, unless the cursor was moved while paused (a click, Rewind, a skip, `seekTo`): then Stop leaves it where it was moved. The same under both providers

### ClearAllButton

Stops playback and calls `onClearAll`, which removes the tracks.

```tsx
<ClearAllButton onClearAll={() => arrangement.setTracks([])} />
```

The `label` prop replaces the text, `Clear All`. The button is unavailable (`aria-disabled="true"`) while a take is on any track, until it is saved.

### RewindButton

Moves the cursor to the start: `seekTo(0)`. During playback, playback goes on from there. Unavailable (`aria-disabled="true"`) while a take runs, as are the three buttons below: the playhead stays with the take.

```tsx
<RewindButton />
```

### FastForwardButton

Moves the cursor to the end of the audio: `seekTo` with the length of the audio (`useTimeline().duration` under `WebAudioProvider`, the track's length under `MediaElementProvider`). Unavailable only while a take runs. During playback, playback goes on from there.

```tsx
<FastForwardButton />
```

### SkipBackwardButton and SkipForwardButton

Move the cursor back or forward by `skipAmount` seconds from the current playback position, never below 0. Under `WebAudioProvider` the timeline has no end, so Skip Forward keeps going past the end of the audio; under `MediaElementProvider` it stops at the end of the audio. During playback, playback goes on from the new position.

```tsx
<SkipBackwardButton />
<SkipForwardButton skipAmount={10} />
```

**Props:**

- `skipAmount` (optional): seconds to skip. Default 5

### SetLoopRegionButton

Creates a loop region from the current selection, or clears an existing loop region.

```tsx
<SetLoopRegionButton />
```

**Behavior:**

- Unavailable (`aria-disabled="true"`) when no selection exists and no loop region is set
- Shows "Set Loop" when no loop region exists
- Shows "Clear Loop" when a loop region is set
- Click to toggle between setting and clearing the loop region

### LoopButton

Toggles loop mode for the loop region.

```tsx
<LoopButton />
```

**Behavior:**

- A toggle: `aria-pressed` is `true` while looping is on, and the button is filled then and outlined while it is off. Its label, "Loop", does not change
- `children` replace the label: `<LoopButton>Schleife</LoopButton>`
- If no loop region exists when enabling, creates a default loop region (first 10s or 25% of duration)
- When enabled, playback loops when the cursor enters and reaches the end of the loop region
- Loop region is displayed in the timescale area and can be dragged to adjust
- While it is, a press on the ruler belongs to the loop: a drag draws a new region, a click beside the region clears it, and neither seeks

**Workflow:**

1. Create a selection by clicking and dragging on the waveform
2. Click SetLoopRegionButton to create a loop region from the selection (or, with looping on, drag in the timescale)
3. Click LoopButton to enable looping
4. Play - when the cursor reaches the loop region, it will loop

---

## Zoom Controls

### ZoomInButton

Decreases samplesPerPixel for more detail.

```tsx
<ZoomInButton />
```

**Behavior:**

- Unavailable (`aria-disabled="true"`) at minimum zoom (128 spp), and when you pass `disabled`

### ZoomOutButton

Increases samplesPerPixel for wider view.

```tsx
<ZoomOutButton />
```

**Behavior:**

- Unavailable (`aria-disabled="true"`) at maximum zoom (8192 spp), and when you pass `disabled`

---

## Volume Controls

### MasterVolumeControl

Slider for overall output volume.

```tsx
<MasterVolumeControl />
```

The control sets the master volume from 0 (silent) to 1 (full), and that is what it passes to `setMasterVolume` and shows from `useMixer().masterVolume`. `setMasterVolume` itself takes any finite number of 0 or more (above 1 boosts); anything else throws. The `<input type="range">` it draws runs from 0 to 100, and the control divides by 100; a master volume above 1 set another way shows at the slider's end.

### Track volume

`<TrackVolumeSlider />`, among the children of `<WaveformTrackControls>`: see [Track Controls](#track-controls). For a slider outside the controls column, read the value from `useMixer().trackStates[i].volume` (the entry of `tracks[i]`; every track has one, also while its audio loads) and set it with `useEditorControls().setTrackVolume(tracks[i].id, volume, { gesture: gesture.id })`, with one `createMixerGesture()` (from `@waveform-playlist/core`) per slider so that a drag is one undo step (see [Undo of Mixer Moves](/docs/react/guides/track-management#undo-of-mixer-moves)).

---

## Position Display

### AudioPosition

Shows the current playback position. It follows playback through the provider's animation loop, and shows the resting cursor position while stopped. It is a `timer` (`role="timer"`), which is not live: a screen reader reads the time when asked, not at every frame.

| Prop         | Type     | Default            | Description             |
| ------------ | -------- | ------------------ | ----------------------- |
| `aria-label` | `string` | `'Audio position'` | The readout's name      |
| `className`  | `string` |                    | A class for the element |

```tsx
<AudioPosition />
```

The format is the provider's current time format (`TimeFormatSelect`, or `setTimeFormat` from `usePlaybackControls()`); the default is `hh:mm:ss.uuu`. Works under either provider.

---

## Playback Speed

### PlaybackRateSelect

`MediaElementProvider` only. A dropdown (a native `<select>` with the accessible name "Playback speed") that shows and sets the provider's playback rate.

```tsx
<PlaybackRateSelect />
<PlaybackRateSelect rates={[0.75, 1, 1.5]} />
```

| Prop        | Type                | Default                        | Description                                    |
| ----------- | ------------------- | ------------------------------ | ---------------------------------------------- |
| `rates`     | `readonly number[]` | `[0.5, 0.75, 1, 1.25, 1.5, 2]` | The speeds to offer, in the order to list them |
| `className` | `string`            | -                              | Class for the wrapper element                  |

A current speed that is not among `rates` (set from code with `setPlaybackRate`) is listed as an extra option. The base component of the same name in `@waveform-playlist/ui-components` takes `value`, `onChange`, `rates`, `disabled` and `className`, for use without the provider.

---

## Time Format

### TimeFormatSelect

Dropdown for selecting time display format.

```tsx
<TimeFormatSelect />
```

**Options:**

- `seconds` - whole seconds: `3726`
- `thousandths` - seconds with three decimals: `3725.500`
- `hh:mm:ss` - `01:02:06`
- `hh:mm:ss.u` - `01:02:05.5`
- `hh:mm:ss.uu` - `01:02:05.50`
- `hh:mm:ss.uuu` - `01:02:05.500`

---

### SelectionTimeInputs

Either provider. Two text inputs for the start and the end of the selection; an edit sets the selection on Enter, with the focus staying in the input, and when the input loses focus. Escape puts the time back. In the clock formats an edit may also be typed as `1.5` (seconds) or `1:30` (minutes and seconds). Text that is not a time changes nothing: it stays, with a message that is shown and spoken, until it is changed or the selection is. A start typed after the end (or an end before the start) makes the two times change places: the smaller is the start, and the cursor goes there.

```tsx
<SelectionTimeInputs />
<SelectionTimeInputs notATime="Keine Zeitangabe. Zum Beispiel 00:01:23.500" />
```

`notATime` is the message. The default is English, with an example in the format shown: `Not a time. Write it like 00:01:23.500`. Its space under the input is always kept, so nothing moves when it appears; in a row, `align-items: baseline` keeps the inputs level with what is beside them.

The times are shown and parsed in the provider's time format: the one `TimeFormatSelect` shows and `usePlaybackControls().setTimeFormat()` sets. No select has to be on the page. The controlled component of the same name in `@waveform-playlist/ui-components` takes the format as a prop: `selectionStart`, `selectionEnd`, `onSelectionChange`, `format` (default `hh:mm:ss.uuu`), `className`, `notATime`. `TimeInput`, from the same package, is one such input.

## Checkboxes

### ContinuousPlayCheckbox

Toggle for continuous play, which governs annotation playback:

- **Off:** playing an annotation stops at that annotation's end.
- **On:** playback continues through the following annotations.

Switching it on while an annotation is playing lets playback continue past that annotation. Playing the selection (the Play button or Space with a selection highlighted) is not affected by the toggle: the selection plays from its start to its end either way. An annotation you click follows the toggle even while a selection is highlighted elsewhere, and the selection stays highlighted. It is not the loop control; see `LoopButton`.

```tsx
import { ContinuousPlayCheckbox } from '@waveform-playlist/annotations';

<ContinuousPlayCheckbox />;
```

It is an export of `@waveform-playlist/annotations`, as `LinkEndpointsCheckbox`, `EditableCheckbox` and `DownloadAnnotationsButton` are. The four need a playlist provider above them (either one) and throw without one; they do not need `<AnnotationProvider>`. It shows the provider's `continuousPlay` option (`useAnnotationOptions()`) and sets it with `setContinuousPlay` of `usePlaybackControls()`.

### LinkEndpointsCheckbox and EditableCheckbox

Either provider. `LinkEndpointsCheckbox` shows and sets the provider's `linkEndpoints` option: whether a dragged annotation edge takes the edge it touches along. `EditableCheckbox` shows and sets the `editable` option: whether the edges of the annotation boxes can be dragged, and whether the text and ids in the annotation list can be edited and its action buttons are shown.

```tsx
import { LinkEndpointsCheckbox, EditableCheckbox } from '@waveform-playlist/annotations';

<LinkEndpointsCheckbox />
<EditableCheckbox>Allow editing</EditableCheckbox>
```

The three annotation checkboxes take `disabled`, `children`, the label (default "Continuous Play", "Link Endpoints" and "Editable Annotations"), and a `className`, set on the element that wraps the input and its label. The `id` of each input is generated, so the same checkbox can be rendered twice on a page.

`DownloadAnnotationsButton` (also `@waveform-playlist/annotations`, either provider) downloads the provider's annotations as an array of Aeneas fragments. Props: `filename` (default `annotations.json`), `children` (the label, default "Download JSON"), `title` (the tooltip), `disabled`, `className`. It is unavailable (`aria-disabled="true"`) while `disabled` is set and while there are no annotations.

### AutomaticScrollCheckbox

Toggle for auto-scrolling during playback. While it is on, a drag on the waveform during playback does not select a range: the press and its release seek to where the press landed.

```tsx
<AutomaticScrollCheckbox />
```

---

## Track Controls

The control panel of a track is composed from pieces. Each piece is bound to the track whose panel it is rendered in: it takes no prop for the track and works only among the children of [`<WaveformTrackControls>`](#waveformtrackcontrols), which renders them once per track. Elsewhere a piece throws the message of [`useTrack()`](/docs/react/api/hooks#usetrack). The guide is [Track Management](/docs/react/guides/track-management).

```tsx
import {
  DefaultTrackControls,
  TrackName,
  TrackMuteButton,
  TrackSoloButton,
  TrackVolumeSlider,
  TrackPanSlider,
  TrackMenuButton,
  TrackRemoveButton,
  TrackReorderGrip,
} from '@waveform-playlist/browser/web-audio';
```

Each control is named with its track, after the word it shows: `Mute, Vocals`, `Volume, Vocals`, `Remove track Vocals`, so a screen reader's list of controls and a voice-control command ("click Mute") tell the tracks apart; the sliders speak their value (`75%`, `Left 30`, `Centre`). A track whose name is empty or only whitespace is `Untitled` (`<WaveformViewOptions untitledTrack>`). Every word can be supplied by the app: the visible word is `children`, a spoken name built from the track's name is a `label` function, a spoken value a `formatValueText` function. A function that throws or returns something that is not a string falls back to the English default, with one development warning per piece and prop; one that returns an empty or blank string falls back too, with no warning. The English defaults are core's `DEFAULT_TRACK_CONTROL_TEXT`, which dawcore's track controls speak too.

The pieces work while a track's audio is still loading: the values are the arrangement's mix, and a change made then is kept. While a take is recorded onto a track (`useTrack().isRecording`), its mute button is unavailable (`aria-disabled="true"`) and shown pressed: the take plays the track muted, while its own mute is left as it is. Every change the pieces make is an undo step: a click on mute or solo is one, and a drag of `<TrackVolumeSlider />` or `<TrackPanSlider />`, or a held arrow key on it, is one.

The controls are pointer targets of at least 24 × 24 CSS px (WCAG 2.5.8): the buttons of that size or larger, and the sliders 24 px high with a thinner line drawn in them.

### DefaultTrackControls

The default panel: the name, the track menu, mute, solo, volume and pan. It is what `<WaveformTrackControls />` draws when it has no children. It has no remove button and no reorder grip: render `<TrackRemoveButton>` or `<TrackReorderGrip />` beside it.

The name, the buttons and the two sliders need a track 98 px high (`waveHeight` times its channels, plus 24 px with clip headers; the default is 100). A lower one is drawn without the pan slider, and under 74 px without the volume slider too, so the name and the buttons are whole from 50 px; `<daw-editor>` follows the same rule. The children's height counts: at 100 px a child takes the place of the pan slider. A slider that has the focus, or is being dragged, stays until that ends. The panel is as high as its track, so an app that sets a lower height, or adds a control of its own, sizes or designs its controls for that height, with [a panel of its own](/docs/react/guides/track-management#composing-a-panel-from-the-pieces).

| Prop       | Type        | Description                               |
| ---------- | ----------- | ----------------------------------------- |
| `children` | `ReactNode` | Drawn inside the panel, below the sliders |

```tsx
<WaveformTrackControls>
  <DefaultTrackControls>
    <MyTrackColorPicker />
  </DefaultTrackControls>
  <TrackRemoveButton onRemove={removeTrack} />
</WaveformTrackControls>
```

The panel fills the slot. An element rendered beside it in the normal flow is therefore outside the visible slot; a control of your own goes inside, as a child, unless it positions itself as the remove button and the grip do.

### TrackName

The track's name, trimmed, on one line, cut off with an ellipsis; the untitled word (`<WaveformViewOptions untitledTrack>`, default `Untitled`) for a track whose name is empty or only whitespace. No props. The element has the attribute `data-track-name`.

### TrackMuteButton and TrackSoloButton

Toggle buttons showing "Mute" and "Solo", with `aria-pressed`, named with the track: `Mute, Vocals`. Each click is an undo step. The mute button is unavailable (`aria-disabled="true"`), and pressed, while a take is recorded onto the track.

| Prop       | Type                            | Default                                | Description                                                                                                                                                                                                                                                                     |
| ---------- | ------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `children` | `ReactNode`                     | `'Mute'` / `'Solo'`                    | The visible word. Spoken before the track's name when it is text: a string, a number, or an array or fragment of them (`Stumm, Vocals`). Other content (an icon, a translation component) is spoken as the English word: give `label` with it (one development warning without) |
| `label`    | `(trackName: string) => string` | the word, a comma and the track's name | The spoken name. Keep the visible word in it, at the start, for voice control                                                                                                                                                                                                   |

```tsx
<TrackMuteButton label={(name) => `Couper ${name}`}>Couper</TrackMuteButton>
```

### TrackVolumeSlider

The track's volume, 0 to 1 in steps of 0.01, between two speaker icons. The input is named `Volume, Vocals` and speaks its value as a percentage (`75%`). A drag, or a held arrow, Page, Home or End key, is one undo step.

| Prop              | Type                            | Default                | Description                         |
| ----------------- | ------------------------------- | ---------------------- | ----------------------------------- |
| `label`           | `(trackName: string) => string` | `Volume, <track name>` | The spoken name                     |
| `formatValueText` | `(value: number) => string`     | `75%`                  | The spoken value (`aria-valuetext`) |

### TrackPanSlider

The track's pan, -1 (left) to 1 (right) in steps of 0.01, between "L" and "R" (hidden from assistive technology). The input is named `Pan, Vocals` and speaks its value in words: `Left 30`, `Centre`, `Right 30`. A drag, or a held key, is one undo step, as for the volume slider. It takes the props of `TrackVolumeSlider`, with the default `Pan, <track name>` for `label` and the words above for `formatValueText`.

### TrackMenuButton

The track's menu: how the track is drawn (waveform, spectrogram, both) and its spectrogram settings. No props. It draws nothing without a `SpectrogramProvider` above the view, and nothing for a MIDI track. A click on the button selects the track, as on every control in the slot.

### TrackRemoveButton

A close button at the top left corner of the track's slot (it positions itself; put it anywhere among the children). A click calls `onRemove`. It selects the track first, as a click on every control in the slot does, so nothing is selected once the track is gone. The keyboard focus then goes to the next track's remove button ([Track Management](/docs/react/guides/track-management#a-remove-button-and-a-reorder-grip)). One press of Enter removes one track, however long it is held. It is unavailable (`aria-disabled="true"`, focus kept) while a take is on the track, which [stays until the take is saved](/docs/react/guides/recording).

| Prop       | Type                            | Description                                                                      |
| ---------- | ------------------------------- | -------------------------------------------------------------------------------- |
| `onRemove` | `(trackId: TrackId) => void`    | Called with the track's id. Removing the track from your `tracks` is yours to do |
| `label`    | `(trackName: string) => string` | The button's name and tooltip. Default `Remove track <track name>`               |

Pass a function that keeps its identity (`useCallback`, or a hook's stable function): a new function on every render of your component renders every panel each time.

### TrackReorderGrip

A drag grip with a move-up and a move-down button, at the right edge of the track's slot (it positions itself), each named with the track: `Move track up Vocals`, `Drag to reorder track Vocals` (the grip's tooltip too), `Move track down Vocals`. The props `moveUpLabel`, `moveDownLabel` and `dragLabel`, each `(trackName: string) => string`, replace them. The default panel makes room for it on both sides when the grip is rendered beside the panel, as a sibling (CSS `:has()`). The buttons work with no other setup; dragging needs a `ClipInteractionProvider` above the view. The up button is unavailable (`aria-disabled="true"`) for the first track, the down button for the last. A click on the grip or a button selects the track, and so does a drag. The element around them has the attribute `data-track-reorder-grip`.

A reorder is committed with `useEditorControls().reorderTrack(trackId, toIndex)`: an undo step of the arrangement, which the view and the engine follow.

For a grip element of your own, see [`useTrackReorderHandle()`](/docs/react/api/hooks#usetrackreorderhandle).

### A panel of your own

Any component among the children can read its track with [`useTrack()`](/docs/react/api/hooks#usetrack):

```tsx
function TrackGainReadout() {
  const { volume } = useTrack();
  return <span>{Math.round(volume * 100)}%</span>;
}

<WaveformTrackControls>
  <DefaultTrackControls>
    <TrackGainReadout />
  </DefaultTrackControls>
</WaveformTrackControls>;
```

---

## Export Controls

### ExportWavButton

Export the playlist to a WAV file.

```tsx
<ExportWavButton />
```

**Props:**

| Prop                        | Type                                                             | Default            | Description                                                                                                                                                                           |
| --------------------------- | ---------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`                     | `string`                                                         | `'Export WAV'`     | Button label                                                                                                                                                                          |
| `exportingLabel`            | `string`                                                         | `'Exporting WAV…'` | Button label while an export is running                                                                                                                                               |
| `filename`                  | `string`                                                         | `'export'`         | Downloaded file name (without extension). A single track's file is `<filename>_<track name>.wav`, with control characters and `/ \ : * ? " < > \|` in the track name replaced by `_`  |
| `trackId`                   | `TrackId`                                                        | -                  | The one track to export. Left out, the mix is exported                                                                                                                                |
| `channels`                  | `1 \| 2`                                                         | `2`                | Channels of the file. `1` is the mix of both sides, (left + right) / 2                                                                                                                |
| `duration`                  | `number`                                                         | -                  | Length of the file in seconds, exactly. Left out, the file ends with its content and the tail of its effects                                                                          |
| `bitDepth`                  | `16 \| 32`                                                       | `16`               | WAV bit depth (16-bit PCM or 32-bit float)                                                                                                                                            |
| `effectsFunction`           | `OfflineEffectsFunction`                                         | -                  | Master effects chain for the offline render, e.g. `createOfflineEffectsFunction()` of `useDynamicEffects()`                                                                           |
| `createOfflineTrackEffects` | `(trackId: TrackId) => OfflineTrackEffectsFunction \| undefined` | -                  | Each track's effects chain for the offline render, e.g. `createOfflineTrackEffectsFunction` of `useTrackDynamicEffects()`                                                             |
| `className`                 | `string`                                                         | -                  | CSS class name                                                                                                                                                                        |
| `onExportStart`             | `() => void`                                                     | -                  | Callback when an export starts, before it renders: clear the outcome of the previous export here. A throw from it is not passed to `onExportError`, and no export starts              |
| `onExportComplete`          | `(blob: Blob) => void`                                           | -                  | Callback when export succeeds                                                                                                                                                         |
| `onExportError`             | `(error: Error) => void`                                         | -                  | Callback when export fails. Without it, the failure is written to the console (`console.error`, the error as the second argument). A throw from `onExportComplete` is not passed here |

**Behavior:**

- Shows `exportingLabel` while it exports, without a percentage: `useExportWav().progress` moves in milestones and does not follow the render
- Unavailable (`aria-disabled="true"`) while it exports, and when the playlist has no tracks. A track whose audio is still loading counts as a track: the export then renders the clips that have loaded. While none has, a press fails with `No clips to export` (`onExportError`), unless `duration` is given
- Automatically triggers download when complete
- Clip fades are always exported. Effects are exported when their functions are given: leave out `effectsFunction` and `createOfflineTrackEffects` for an export without effects.
- The file ends at the end of the last clip, or of the last MIDI note still fading out, and with effects runs on until their tail is quiet, at most 60 s. A `duration` ends it there instead, without a fade.
- `onExportComplete` gets the file only. For its length, call `useExportWav()`, whose result has `duration`.
- The mix is every audible track: a muted track is left out, soloed or not, and when a track is soloed only soloed tracks are heard.
- The file has two channels, also when every track is mono, unless `channels` is `1`.
- The button keeps its export state to itself. To show `isExporting` or `progress` elsewhere on the page, call [`useExportWav()`](./hooks.md#useexportwav) and draw your own button.

**Example:**

```tsx
import { useState } from 'react';
import { ExportWavButton } from '@waveform-playlist/browser/tone';

function ExportMix() {
  const [exportError, setExportError] = useState<string | null>(null);
  return (
    <>
      <ExportWavButton
        filename="my-mix"
        bitDepth={16}
        onExportStart={() => setExportError(null)}
        onExportComplete={(blob) => console.log('Exported:', blob.size, 'bytes')}
        onExportError={(error) => setExportError(error.message)}
      />
      {/* Shown only: the provider announces a failed export to a screen reader. */}
      {exportError && <p>{exportError}</p>}
    </>
  );
}
```

**Single Track Export:**

The track named by `trackId` is exported as it sounds on its own: with its volume, pan and track effects, and through the master chain when `effectsFunction` is given; its mute and the other tracks' solo are ignored. The file lasts as long as the mix, so stems exported one by one line up when each is exported after loading has finished. For all of them at once, see [One File per Track](./hooks.md#one-file-per-track).

```tsx
import { useTimeline } from '@waveform-playlist/browser/web-audio';
import { ExportWavButton } from '@waveform-playlist/browser/tone';

function ExportFirstTrack() {
  const { tracks } = useTimeline();
  return <ExportWavButton label="Export Stem" filename="stem" trackId={tracks[0]?.id} />;
}
```

**Export With Tone.js Effects:**

```tsx
import { Reverb } from 'tone';

// Define effects chain
const createEffectsChain = async (masterVolume, destination, isOffline) => {
  const reverb = new Reverb({ decay: 2.5, wet: 0.3 });
  // A Reverb is silent until it has made its impulse response
  await reverb.ready;
  masterVolume.connect(reverb);
  reverb.connect(destination);

  // Return cleanup function
  return () => {
    reverb.dispose();
  };
};

// Use in export button
<ExportWavButton
  label="Export with Reverb"
  filename="mix-with-effects"
  effectsFunction={createEffectsChain}
/>;
```

Stop playback before an export whose own function waits: while it does, the offline context is Tone's current one, and a clip or a node of the live playback that starts then lands on it. The functions of `useDynamicEffects()` and `useTrackDynamicEffects()` do not wait there for Tone's effects; they do for WAM plugins and registered effects.

---

## Complete Example

```tsx
import {
  WaveformTimescale,
  WaveformTracks,
  WaveformSelection,
  WaveformPlayhead,
  WaveformViewOptions,
  PlayPauseButton,
  StopButton,
  RewindButton,
  FastForwardButton,
  AudioPosition,
  TimeFormatSelect,
  AutomaticScrollCheckbox,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
  SetLoopRegionButton,
  LoopButton,
  ZoomInButton,
  ZoomOutButton,
  MasterVolumeControl,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { ExportWavButton } from '@waveform-playlist/browser/tone';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';

function FullFeaturedPlaylist() {
  const createAdapter = useToneAdapter();
  // The rows are there at once; each clip is drawn when its file has loaded. Play works once the playlist is ready
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/track1.mp3', name: 'Track 1' }),
    audioTrack({ src: '/audio/track2.mp3', name: 'Track 2' }),
  ]);

  return (
    <WebAudioProvider
      arrangement={arrangement}
      createAdapter={createAdapter}
      samplesPerPixel={1024}
    >
      {/* Transport Controls */}
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
        <RewindButton />
        <PlayPauseButton />
        <StopButton />
        <FastForwardButton />
        <SetLoopRegionButton />
        <LoopButton />
      </div>

      {/* Zoom Controls */}
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
        <ZoomInButton />
        <ZoomOutButton />
      </div>

      {/* Volume and Position */}
      <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', marginBottom: '1rem' }}>
        <MasterVolumeControl />
        <AudioPosition />
        <TimeFormatSelect />
      </div>

      {/* Options */}
      <div style={{ display: 'flex', gap: '1rem', marginBottom: '1rem' }}>
        <AutomaticScrollCheckbox />
      </div>

      {/* Export */}
      <div style={{ marginBottom: '1rem' }}>
        <ExportWavButton filename="my-mix" />
      </div>

      {/* The view: the parts of <Waveform /> without the annotation row, with a 180 px controls column
          and 100 px rows */}
      <WaveformViewOptions waveHeight={100}>
        <WaveformRoot>
          <WaveformTimescale />
          <WaveformLoopRegion />
          <WaveformTrackControls width={180} />
          <WaveformTracks />
          <WaveformSelection />
          <WaveformPlayhead />
        </WaveformRoot>
      </WaveformViewOptions>
    </WebAudioProvider>
  );
}
```

---

## Styling Components

The transport, loop, zoom and export buttons take a `className` (no `style`); `TrackMenuButton` takes no props, and `TrackMuteButton` and `TrackSoloButton` take only their words (`children`, `label`; see [Track Controls](#trackmutebutton-and-tracksolobutton)):

```tsx
<PlayPauseButton className="my-play-button" />
```

For consistent styling, use the theme system or wrap components. A button that is unavailable for now (Stop while stopped, Zoom In at its limit) has `aria-disabled="true"`, not `disabled`: it keeps focus and ignores a press, and Space or Enter on it goes to the keyboard shortcuts. Style it with `[aria-disabled='true']`:

```tsx
const StyledStopButton = styled(StopButton)`
  background: #0066cc;
  color: white;
  border: none;
  padding: 0.5rem 1rem;
  border-radius: 4px;
  cursor: pointer;

  &:hover:not([aria-disabled='true']) {
    background: #0055aa;
  }

  &[aria-disabled='true'] {
    background: #cccccc;
    cursor: not-allowed;
  }
`;
```

## See Also

- [WebAudioProvider](/docs/react/api/providers/web-audio-provider)
- [Hooks](/docs/react/api/hooks)
- [Theming Guide](/docs/react/guides/theming)
