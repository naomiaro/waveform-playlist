---
sidebar_position: 16
description: 'Compose the waveform view from its parts: timescale, track controls, tracks, clip headers, fades, the timeline grid, annotation boxes, selection and playhead'
---

# Composing the View

The waveform view is made of parts. Each thing it draws (the time ruler, the track controls, the tracks, the playhead) is a component, and it is drawn because you render it inside a root. There are no props that switch a part on or off.

Three compositions are ready-made. Use one when it fits, and write your own when it does not.

## Ready-Made Compositions

| Component                  | Provider               | Is                                                                                                                                                                 |
| -------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<Waveform />`             | `WebAudioProvider`     | timescale, loop region, track controls (a 200 px column), tracks, annotation boxes, selection, playhead; the annotation text list below when there are annotations |
| `<WaveformEditor />`       | `WebAudioProvider`     | `<Waveform />` with clip headers and fade curves, and the [clip panel](./editing-clips.md#the-clip-panel) below while clips can be dragged                         |
| `<MediaElementWaveform />` | `MediaElementProvider` | timescale, the one track, annotation boxes, selection, playhead; the annotation text list below when there are annotations                                         |

They take `className` only: nothing about what is drawn, no option of a part, and no row height or bar style (those are [view options](#view-options)). See the [Components reference](/docs/react/api/components#the-view-roots-parts-and-ready-made-compositions) for the props.

```tsx
import { WebAudioProvider, Waveform } from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';

const createAdapter = useToneAdapter();
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  <Waveform />
</WebAudioProvider>;
```

## The Parts

| Part                       | Draws                                                        | Options                                                                                                                                   | Provider               |
| -------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `WaveformRoot`             | the frame: the scrolling area and the places the parts go to | `className`, `aria-label` (the spoken name of the view, default `Audio editor`), `aria-labelledby` (the id of an element that names it)   | `WebAudioProvider`     |
| `MediaElementWaveformRoot` | the same for the MediaElement player                         | `className`                                                                                                                               | `MediaElementProvider` |
| `WaveformTimescale`        | the time ruler, in a strip above the tracks                  | `renderTick`, `labelCharWidth` (pixels per label character, for labels `renderTick` draws in another size), `height` (pixels, default 30) | either                 |
| `WaveformLoopRegion`       | the draggable loop region, in the same strip                 | none                                                                                                                                      | `WebAudioProvider`     |
| `WaveformTrackControls`    | the column of track controls, left of the scrolling area     | `width` (pixels, default 200); children: the control panel of one track                                                                   | `WebAudioProvider`     |
| `WaveformTracks`           | the track rows with their clips                              | `gainScaled`, `clipLabel` (the spoken name of the list of clips); children: the four below                                                | either                 |
| `WaveformClipHeaders`      | a header on every clip                                       | none                                                                                                                                      | either                 |
| `WaveformFades`            | each clip's fade-in and fade-out curves                      | none                                                                                                                                      | either                 |
| `WaveformGrid`             | the timeline grid under the track rows                       | none                                                                                                                                      | `WebAudioProvider`     |
| `WaveformRecordingPreview` | the take being recorded, in its track                        | `recordingState`                                                                                                                          | `WebAudioProvider`     |
| `WaveformAnnotationBoxes`  | the row of annotation boxes, with the drag of their edges    | `getLabel`, `height` (whole pixels, default 32)                                                                                           | either                 |
| `WaveformSelection`        | the highlighted selection                                    | none                                                                                                                                      | either                 |
| `WaveformPlayhead`         | the playhead                                                 | `renderPlayhead`                                                                                                                          | either                 |

`WaveformTimescale`, `WaveformTracks`, `WaveformClipHeaders`, `WaveformFades`, `WaveformGrid`, `WaveformAnnotationBoxes`, `WaveformSelection` and `WaveformPlayhead` are exported from `@waveform-playlist/browser`. `WaveformRoot`, `WaveformLoopRegion`, `WaveformTrackControls` and `WaveformRecordingPreview` are exported from `@waveform-playlist/browser/web-audio`, and `MediaElementWaveformRoot` from `@waveform-playlist/browser/media-element`.

`<ClipControls>` is not a part: it is the [panel of the selected clip](./editing-clips.md#the-clip-panel), placed anywhere under the `ClipInteractionProvider`, usually below the root.

`<AnnotationList>` is not a part: it is the annotation text list, rendered anywhere under either provider, usually below the root. Its options are `height`, `actions`, `scrollActivePosition`, `scrollActiveContainer` and a function child that draws a row. See the [Annotations guide](/docs/react/guides/annotations#the-two-components).

## A Composition

This is what `<Waveform />` renders. Start from it and change what you need:

```tsx
import {
  WaveformTimescale,
  WaveformTracks,
  WaveformAnnotationBoxes,
  WaveformSelection,
  WaveformPlayhead,
  AnnotationList,
} from '@waveform-playlist/browser';
import {
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
} from '@waveform-playlist/browser/web-audio';

<WaveformRoot>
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

The two annotation elements draw nothing while the playlist has no annotations, so they can stay in a composition that may get some. Both need the `AnnotationProvider` of `@waveform-playlist/annotations` above them: without it the boxes draw nothing, and the list draws nothing and warns once in a development build.

An editor with a narrower controls column, a close button on each track, clip headers, fade curves and a playhead with a marker:

```tsx
import {
  WaveformTimescale,
  WaveformTracks,
  WaveformClipHeaders,
  WaveformFades,
  WaveformSelection,
  WaveformPlayhead,
} from '@waveform-playlist/browser';
import {
  ClipInteractionProvider,
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
  DefaultTrackControls,
  TrackRemoveButton,
} from '@waveform-playlist/browser/web-audio';
import { PlayheadWithMarker } from '@waveform-playlist/ui-components';

<ClipInteractionProvider>
  <WaveformRoot className="my-editor">
    <WaveformTimescale />
    <WaveformLoopRegion />
    <WaveformTrackControls width={160}>
      <DefaultTrackControls />
      <TrackRemoveButton onRemove={removeTrack} />
    </WaveformTrackControls>
    <WaveformTracks gainScaled>
      <WaveformClipHeaders />
      <WaveformFades />
    </WaveformTracks>
    <WaveformSelection />
    <WaveformPlayhead renderPlayhead={PlayheadWithMarker} />
  </WaveformRoot>
</ClipInteractionProvider>;
```

`<WaveformEditor />` with the timeline grid under the rows. No ready-made composition draws the grid, so an editor that wants one is written out:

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
  AnnotationList,
} from '@waveform-playlist/browser';
import {
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
} from '@waveform-playlist/browser/web-audio';

<WaveformRoot>
  <WaveformTimescale />
  <WaveformLoopRegion />
  <WaveformTrackControls />
  <WaveformTracks>
    <WaveformClipHeaders />
    <WaveformFades />
    <WaveformGrid />
  </WaveformTracks>
  <WaveformAnnotationBoxes />
  <WaveformSelection />
  <WaveformPlayhead />
</WaveformRoot>
<AnnotationList />
```

A bare waveform, with no ruler and no controls:

```tsx
<WaveformRoot>
  <WaveformTracks />
  <WaveformSelection />
  <WaveformPlayhead />
</WaveformRoot>
```

What each part does when it is there:

- **`WaveformTimescale`** and **`WaveformLoopRegion`** share a strip above the tracks. The strip exists when a root has either of them. It is as tall as the `height` of the first `<WaveformTimescale>` (30 px by default; the root reads it from the element), and 30 px when it holds only a loop region. The loop region draws nothing while looping is off.
- **`WaveformTrackControls`** makes the controls column exist. Without it there is no column. Its `width` (a positive number, 200 by default) is read by the root from the element; with `0`, a negative number or `NaN` no column is drawn and a development warning says so.
- The children of **`WaveformTrackControls`** are the control panel of one track; the part renders them once per track. Without children it draws `<DefaultTrackControls />`. See [The Panel of a Track](#the-panel-of-a-track).
- **`WaveformClipHeaders`** adds a header to every clip and to the height of every row. Inside a `ClipInteractionProvider` the header is what a clip is dragged by, and the trim handles come with it.
- **`WaveformPlayhead`** is always drawn: while playing, paused and at rest, with a range selected or not.
- **`WaveformGrid`** draws the timeline grid under the track rows, at the ticks of the ruler the view draws (whether or not `<WaveformTimescale>` is rendered): in time mode a line at every tick of the time ruler; under a [`BeatsAndBarsProvider`](/docs/react/guides/beats-and-bars#the-timeline-grid) in beats mode a line at every tick of the beats ruler and a stripe on every other beat. Major ticks are drawn in the theme's `gridMajorLineColor`, the others in `gridMinorLineColor`, the stripes in `gridHighlightColor` ([Theming](/docs/react/guides/theming#the-timeline-grid)). While it is drawn the rows have no background of their own, the clips stay solid, and a selected track's row is tinted with `gridSelectedTrackBackground`. It is decorative (`aria-hidden`): the ruler carries the same positions as text. It covers the rows only, never the annotation row. It is the first child of the tracks area, the element with `data-waveform-tracks`, in a box with `data-waveform-grid`; its lines and stripes are elements (no canvas), for the visible part of the timeline only.

### The Panel of a Track

What is drawn for a track in the controls column is what you write between `<WaveformTrackControls>` and `</WaveformTrackControls>`. It is written once and rendered for every track, and the components in it are bound to the track they are drawn for:

```tsx
<WaveformTrackControls width={160}>
  <DefaultTrackControls />
  <TrackRemoveButton onRemove={removeTrack} />
  <TrackReorderGrip />
</WaveformTrackControls>
```

`<DefaultTrackControls />` is the built-in panel. `<TrackRemoveButton>` and `<TrackReorderGrip />` are drawn because they are rendered, like every other part, and place themselves at the edges of the track's slot. `onRemove` gets the track's id. The panel can also be composed from the pieces of the default one (`<TrackName />`, `<TrackMuteButton />`, `<TrackVolumeSlider />` and the others), or be a component of your own that reads its track with `useTrack()`. The [Track Management guide](/docs/react/guides/track-management#the-panel-of-a-track) has each of these, the size of the slot a panel gets, and what keeps the panels from rendering with your component.

### MediaElement Player

The same parts, inside `MediaElementWaveformRoot`. This is what `<MediaElementWaveform />` renders:

```tsx
import {
  WaveformTimescale,
  WaveformTracks,
  WaveformAnnotationBoxes,
  WaveformSelection,
  WaveformPlayhead,
  AnnotationList,
} from '@waveform-playlist/browser';
import { MediaElementWaveformRoot } from '@waveform-playlist/browser/media-element';

<MediaElementWaveformRoot>
  <WaveformTimescale />
  <WaveformTracks />
  <WaveformAnnotationBoxes />
  <WaveformSelection />
  <WaveformPlayhead />
</MediaElementWaveformRoot>
<AnnotationList />
```

The two annotation elements draw nothing without annotations. A player without a ruler and with fade curves:

```tsx
<MediaElementWaveformRoot>
  <WaveformTracks>
    <WaveformFades />
  </WaveformTracks>
  <WaveformSelection />
  <WaveformPlayhead />
</MediaElementWaveformRoot>
```

There are no track controls, no loop region and no recording for this player.

## View Options

The row height, the bar style, the playhead width and the filled layout are not props of a root, a part or a provider. They are props of `<WaveformViewOptions>`, which sets them for every root below it:

```tsx
import { WaveformViewOptions } from '@waveform-playlist/browser';
import { WebAudioProvider, Waveform } from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';

const createAdapter = useToneAdapter();
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  <WaveformViewOptions waveHeight={100} barWidth={3} barGap={1} roundedBars>
    <Waveform />
  </WaveformViewOptions>
</WebAudioProvider>;
```

| Prop                | Default    | Is                                                                                                                                    |
| ------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `waveHeight`        | `100`      | height in pixels of one channel of a track                                                                                            |
| `barWidth`          | `1`        | width in pixels of a waveform bar                                                                                                     |
| `barGap`            | `0`        | space in pixels between two bars                                                                                                      |
| `roundedBars`       | `false`    | bars with rounded caps (radius `barWidth / 2`)                                                                                        |
| `progressBarWidth`  | `1`        | width in pixels of the playhead line                                                                                                  |
| `untitledTrack`     | `Untitled` | the name shown for a track whose name is empty or only whitespace, in its controls and in the header of a clip with no name           |
| `emptyTracksHeight` | `200`      | height in pixels of the tracks area while there is no track (also with `<WaveformGrid />`, which then covers that area); `0` for none |
| `timelineLabel`     | `Timeline` | the spoken name of the view's scroll area, a region that is a Tab stop while it has something to scroll                               |

- From 2 samples per pixel and closer the waveform is a line through the audio's samples, not bars: `barWidth`, `barGap` and `roundedBars` do nothing there. Peaks from a file that are coarser than one sample each are drawn as bars at every zoom they reach.
- It works under either provider, and it may sit **above** the provider, also above several: one element styles every player on a page.
- It goes above a root, not inside one: a root reads the options above itself. Written among a root's children it does nothing for that root (and the parts inside it are not recognised), with one warning in development.
- A prop that is left out is taken from the `<WaveformViewOptions>` above, then from the defaults. `0` and `false` count as values. Nest one to change a single option for part of the tree. A nested one cannot return an option to its default: write the value.
- The default track controls are as high as their track: they need 98 px for all of them, 74 px without the pan slider. For a lower `waveHeight`, or with a control of your own, size or design the controls for that height, with [a panel of your own](/docs/react/guides/track-management#composing-a-panel-from-the-pieces).
- Values that cannot be drawn are corrected, each with one warning in development, by the rules `<daw-editor>` draws with (core's): a `waveHeight` is cut to whole pixels, and one that is then not from 1 to 2147483647 is replaced by the default; a `barWidth` that is not a finite number above 0 is replaced by the default; a `barGap` that is not a finite number of 0 or more is replaced by 0; a `progressBarWidth` that is not a finite number above 0 is replaced by 1. A size given as text, from plain JavaScript, is read by HTML's rules first, as `<daw-editor>` reads its attributes: `waveHeight: '40px'` is 40, `barWidth: '1.5px'` is 1.5. An `emptyTracksHeight` is cut to whole pixels, and one that is then not from 0 to 2147483647 is replaced by 200. An `untitledTrack` is trimmed; an empty or blank one keeps `Untitled`, and one that is not a string keeps it with a warning in development.
- `timelineLabel` names a landmark: on a page with several views, give each its own with a `<WaveformViewOptions timelineLabel>` around its root. An empty or blank text keeps `Timeline`.
- `mono` and `theme` are provider props. The provider computes the peaks with `mono`; the theme is also read by controls outside a view.
- The length of the timeline is not an option. `WaveformRoot` always fills its scroll container and has no end: it is drawn one to two container widths past the further of the visible right edge and the playhead, and at least to the end of the furthest annotation. `MediaElementWaveformRoot` is as long as its audio.

The props are in the [Components reference](/docs/react/api/components#waveformviewoptions).

### Two Views Under One Provider

Two roots under one provider draw the same playlist. They share what the provider holds: the zoom, the selection, playback and the cursor. They can differ in the view options, because each root reads the `<WaveformViewOptions>` above it:

```tsx
const createAdapter = useToneAdapter();
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  {/* tall rows, thin bars */}
  <WaveformViewOptions waveHeight={120}>
    <Waveform />
  </WaveformViewOptions>

  {/* compact rows, wide rounded bars, no ruler and no controls */}
  <WaveformViewOptions waveHeight={40} barWidth={3} barGap={1} roundedBars>
    <WaveformRoot>
      <WaveformTracks />
      <WaveformSelection />
      <WaveformPlayhead />
    </WaveformRoot>
  </WaveformViewOptions>
</WebAudioProvider>;
```

Views that share a provider share its zoom. Under `MediaElementProvider` a view at another zoom level is another provider: each provider is independent. Under `WebAudioProvider` with the Tone.js engine (`useToneAdapter`) that is not available by adding a provider today: only one such provider should be mounted on a page, because they share one Tone.js transport. Tracked in [#805](https://github.com/naomiaro/waveform-playlist/issues/805).

Each view registers its scrolling element with the provider; the library's roots do it themselves. Every registered view:

- follows playback: automatic scroll centres the playhead in each view, in that view's own width. On a dense screen the timeline moves by less than a CSS pixel at a time; where the browser keeps whole pixels only (Safari's engine does), the rest is a small CSS `translate` on the content of `WaveformFrame`. To turn a pointer position into a time, measure from that content, not from the scrolling element. Give an element of your own that is `position: sticky` in the timeline the attribute `data-scroll-pinned`, or it moves with it;
- keeps its own place on a zoom: a hovering mouse or pen anchors the view under it, and each other view keeps a selected range that is on screen in it, else the cursor when it is on screen, else its centre in place;
- draws a spectrogram track, at its own row height.

Removing one view leaves the others following. A view hidden in an `<Activity>` stops following while it is hidden. `usePlaybackControls().getScrollContainers()` returns the registered views' scrolling elements in the order they registered (one view: `getScrollContainers()[0]`); a view shown again after an `<Activity>` hid it goes last.

### A View Built From ui-components

A view drawn with the low-level components of `@waveform-playlist/ui-components` (`WaveformFrame` and the channels) registers its scrolling element itself. Pass `WaveformFrame` a `scrollContainerRef` callback that returns `registerScrollContainer(element)`: the returned function removes the view, and the frame hands it to React, which calls it when the element goes.

```tsx
import { useCallback, useMemo, useRef } from 'react';
import { usePlaybackControls } from '@waveform-playlist/browser';
import { WaveformFrame } from '@waveform-playlist/ui-components';

function MyView({ width, children }: { width: number; children: React.ReactNode }) {
  const { registerScrollContainer, getViewNumber } = usePlaybackControls();
  const scrollElementRef = useRef<HTMLDivElement | null>(null);

  // Stable, so React keeps the element attached across renders.
  const scrollContainerRef = useCallback(
    (element: HTMLDivElement | null) => {
      scrollElementRef.current = element;
      const unregister = registerScrollContainer(element);
      return () => {
        unregister?.();
        scrollElementRef.current = null;
      };
    },
    [registerScrollContainer]
  );

  // For the spectrogram rows of this view (below).
  const viewGetters = useMemo(
    () => ({
      getViewNumber: () => getViewNumber(scrollElementRef.current),
      getScrollContainer: () => scrollElementRef.current,
    }),
    [getViewNumber]
  );

  return (
    <WaveformFrame scrollContainerRef={scrollContainerRef} tracksWidth={width}>
      {children}
    </WaveformFrame>
  );
}
```

Keep the callback stable: React detaches and attaches the element again whenever the function changes. The element keeps its place in the list and its number then, but each render removes it and adds it again.

**Spectrogram rows.** Under several views, give each `SpectrogramChannel` of the view two getters: `getViewNumber`, the number the provider gave the view when it first registered (`usePlaybackControls().getViewNumber(element)`: 1, 2, …, never reused), and `getScrollContainer`, the view's scrolling element. The channel reads them when a canvas registers, which happens in the commit that mounts the view, before a value kept in state could reach it: so they read a ref, as `viewGetters` above does. The view number ends the canvas id (`clip-1-ch0-chunk0@2`), so the same clip can be drawn in several views, and the spectrogram provider draws the chunks on screen in that view first.

```tsx
<SpectrogramChannel
  index={channel}
  length={length}
  waveHeight={80}
  clipId={clip.id}
  onCanvasRegister={spectrogram.registerSpectrogramCanvas} // useSpectrogramIntegration()
  onCanvasUnregister={spectrogram.unregisterSpectrogramCanvas}
  getViewNumber={viewGetters.getViewNumber}
  getScrollContainer={viewGetters.getScrollContainer}
/>
```

Two views that draw the same clip without view numbers give its canvases the same ids, and its spectrogram is drawn in one of them only. In development the spectrogram provider says so once in the console.

**Theme colours.** `WaveformRoot` gives its frame the theme's colours; a hand-built `WaveformFrame` takes them as props. Read the provider's theme with styled-components' `useTheme()` and pass `timescaleBackgroundColor={theme.timescaleBackgroundColor}` and `backgroundColor={theme.tracksBackgroundColor}`, or the timescale is drawn on white (in a dark theme too).

The [Multiple Views example](/examples/multiple-views) has a view built this way, with a timescale, spectrogram rows and a playhead, beside a view composed from the browser package's parts.

## Switching a Part On and Off

Render the part or `null`:

```tsx
<WaveformRoot>
  {showRuler ? <WaveformTimescale /> : null}
  <WaveformTrackControls />
  <WaveformTracks>{showFades ? <WaveformFades /> : null}</WaveformTracks>
  <WaveformSelection />
  <WaveformPlayhead />
</WaveformRoot>
```

Written this way (or as `flag && <Part />`), the parts after it keep their state. A list whose length changes (`parts.filter(Boolean)`) remounts the parts after the one that went, unless they have keys.

## Your Own Elements Among the Parts

A child of a root that is not a part is drawn in the scrolling tracks area, in the order you wrote it among the parts drawn there (the tracks, the annotation boxes, the selection, the playhead). It scrolls with the waveform.

To place something at a time, ask `useTimelineAxis()` for its pixel (`pixelAtBeat(beat)` is the same for a beat of the song):

```tsx
import { useTimelineAxis } from '@waveform-playlist/browser';

function Marker({ time }: { time: number }) {
  const left = useTimelineAxis().pixelAtSeconds(time);
  return (
    <div
      style={{
        position: 'absolute',
        top: 0,
        left,
        width: 1,
        height: '100%',
        background: 'orange',
        pointerEvents: 'none',
      }}
    />
  );
}

<WaveformRoot>
  <WaveformTimescale />
  <WaveformTracks />
  <Marker time={12.5} />
  <WaveformSelection />
  <WaveformPlayhead />
</WaveformRoot>;
```

Your own component may wrap anything of its own. It must not wrap a part: see the next section.

## Where a Part Must Be

The root recognises a part by the type of the element, and so does `<WaveformTracks>` for its four children. Therefore:

- A part is a child of its root, or of a fragment in it. A part **wrapped in your own component** is not recognised: a wrapped `<WaveformTimescale>` or `<WaveformTrackControls>` is drawn in the tracks area, a wrapped `<WaveformClipHeaders>` does nothing. Wrap the whole root in your component, not a part.
- `<WaveformClipHeaders>`, `<WaveformFades>`, `<WaveformGrid>` and `<WaveformRecordingPreview>` are children of `<WaveformTracks>` (a fragment is fine) and draw nothing anywhere else. `<WaveformTracks>` renders no other child.
- One `<WaveformTracks>` per root, and it must be the root's own child: the root reads the clip headers from it for the row heights.
- `<WaveformTimescale>`, `<WaveformLoopRegion>`, `<WaveformTrackControls>`, `<WaveformTracks>` and `<WaveformAnnotationBoxes>` throw outside a root ("The timescale must be rendered inside the waveform root"). `<WaveformSelection>` and `<WaveformPlayhead>` draw wherever they are rendered under a provider; they are positioned for the tracks area.
- Two roots under one provider both draw the playlist, each with its own playhead and selection drag. Both follow playback (see [Two Views Under One Provider](#two-views-under-one-provider)).

### Which Provider

- `<WaveformRoot>` needs `WebAudioProvider`; `<MediaElementWaveformRoot>` needs `MediaElementProvider`. Each throws under the other.
- `<WaveformLoopRegion>`, `<WaveformTrackControls>`, `<WaveformGrid>` and `<WaveformRecordingPreview>` need `WebAudioProvider`. Under `MediaElementProvider` the loop region throws ("useLoop needs WebAudioProvider, and the nearest playlist provider here is MediaElementProvider, which does not provide it"); the track controls draw nothing as a child of the root, and throw the same kind of message when wrapped in a component; the grid draws nothing (the one clip fills its row, so it could not be seen), with a warning in development; the recording preview throws once a take runs into the player's track.
- `<WaveformAnnotationBoxes>` and `<AnnotationList>` work under both providers.
- `<WaveformClipHeaders>` under `MediaElementProvider` shows the track's `name` in the header (the untitled word without one). Nothing under that provider supports dragging the clip: leave clip interaction off above it.

### Development Warnings

In development a part that is not where it can work says so once in the console, with the prefix `[waveform-playlist]`. It does not throw. The cases:

- `<WaveformTimescale>`, `<WaveformLoopRegion>` or `<WaveformTrackControls>` drawn among the tracks (it was wrapped in another component).
- `<WaveformClipHeaders>`, `<WaveformFades>`, `<WaveformGrid>` or `<WaveformRecordingPreview>` rendered outside `<WaveformTracks>`.
- A child of `<WaveformTracks>` that is not one of those four.
- `<WaveformGrid>` under `MediaElementProvider`.
- More than one `<WaveformTracks>` in a root, or a `<WaveformTracks>` that the root cannot see (wrapped in another component) while it holds `<WaveformClipHeaders>` or `<WaveformRecordingPreview>`.
- More than one `<WaveformTrackControls>` in a root (each draws a panel per track in the one column), or one whose `width` is not a positive number (no column is drawn).
- `<WaveformTrackControls>` inside `<MediaElementWaveformRoot>`.
- Two views that give a spectrogram clip's canvases the same ids (a [view built from ui-components](#a-view-built-from-ui-components) whose channels have no view number): `SpectrogramProvider` says that a second canvas registered an id, and one view stays blank.

## Recording

`<WaveformRecordingPreview>` draws the take while it is recorded. It only draws: that a take runs is on the arrangement, where `useIntegratedRecording` puts it. See the [Recording guide](/docs/react/guides/recording#keeping-preview-and-clip-in-sync).

## Upgrading

Coming from a version where props on `<Waveform>` and on the provider switched the parts? The [upgrade guide](/docs/react/upgrading#the-view-is-composed-from-parts-the-show-and-render-props-and-the-providers-timescale-and-controls-are-removed) has the replacement for each.

## See Also

- [Components reference](/docs/react/api/components#the-view-roots-parts-and-ready-made-compositions)
- [Custom Drag Setup](/docs/react/guides/custom-drag-setup)
- [Annotations](/docs/react/guides/annotations)
