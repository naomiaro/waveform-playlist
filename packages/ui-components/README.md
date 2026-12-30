# @waveform-playlist/ui-components

React UI components for waveform-playlist — canvas-rendered waveform/spectrogram/piano-roll channels, track controls, VU metering, and the styled-components theming layer.

Used internally by [`@waveform-playlist/browser`](https://www.npmjs.com/package/@waveform-playlist/browser), which composes these components into a full multitrack editor. Most users get this package transitively and never install it directly — reach for it standalone if you're building custom playlist UI (e.g. a bespoke VU meter or a themed control) without the full editor.

## Features

- **Canvas waveform rendering** — `Channel` draws peaks as bars, with an optional `roundedBars` mode
- **Spectrogram & piano-roll channels** — `SpectrogramChannel` and `PianoRollChannel` render alongside waveform as alternate track visualizations
- **Track controls** — mute/solo/volume, track menu, and other transport-adjacent controls
- **Theming** — `ThemeProvider` + `WaveformTheme` (with `defaultTheme` and `darkTheme`) drive every styled component from a single theme object
- **Virtual scrolling** — chunked canvases and viewport tracking so long timelines don't render off-screen content
- **`SegmentedVUMeter`** — standalone level meter with configurable color stops, orientation, and scale
- **`WaveformErrorBoundary`** — catches render errors without depending on `ThemeProvider`

## Installation

```bash
npm install @waveform-playlist/ui-components
```

Peer dependencies (install alongside):

```bash
npm install react react-dom styled-components
```

`@dnd-kit/react` and `@dnd-kit/dom` are optional peers — only needed if you use the drag/trim-enabled clip components.

## Usage

Most components expect the context providers from `@waveform-playlist/browser`, but standalone pieces like `SegmentedVUMeter` work with just props:

```tsx
import { SegmentedVUMeter } from '@waveform-playlist/ui-components';

function TrackMeter({ levels }: { levels: number[] }) {
  return <SegmentedVUMeter levels={levels} channelLabels={['L', 'R']} orientation="vertical" />;
}
```

For a live meter, pass the `meter` source returned by `useOutputMeter` (`@waveform-playlist/browser/tone`) or `useMicrophoneLevel` (`@waveform-playlist/recording`). The component draws each reading straight to the DOM and does not re-render for it:

```tsx
import { SegmentedVUMeter, useMeterLevels } from '@waveform-playlist/ui-components';
import type { MeterSource } from '@waveform-playlist/core';

function LiveMeter({ meter }: { meter: MeterSource }) {
  return <SegmentedVUMeter meter={meter} channelLabels={['L', 'R']} />;
}

// The numbers as React state, at most 10 times a second by default.
function PeakReadout({ meter }: { meter: MeterSource }) {
  const { peakLevels } = useMeterLevels(meter);
  return <span>{Math.round(Math.max(...peakLevels) * 100)}%</span>;
}
```

## The drawing context: `useWaveformViewInfo()`

The drawing primitives (`Track`, `SmartChannel`, `SmartScale`, `SmartGrid`, `TimeScale`) read what they need from the view they are drawn in through `WaveformViewInfoContext`. A root of `@waveform-playlist/browser` (`WaveformRoot`, `MediaElementWaveformRoot`) always publishes it for its view: the options of the `<WaveformViewOptions>` above it (the defaults for those not set), the axis of the provider (where times and beats are drawn: its zoom, its sample rate and the song's tempos) and the height of the timescale strip. Only where there is no root above do the context's own defaults apply: an `axis` of even time at 48000 Hz and 1024 samples per pixel (core's `DEFAULT_SAMPLE_RATE` and `DEFAULT_SAMPLES_PER_PIXEL`), `waveHeight` 100, `timeScaleHeight` 30, `barWidth` 1, `barGap` 0, `roundedBars` false, `progressBarWidth` 1.

```tsx
import { useWaveformViewInfo, type WaveformViewInfo } from '@waveform-playlist/ui-components';

const {
  axis, // axis.pixelAtSeconds(seconds), axis.pixelAtBeat(beat), axis.samplesPerPixel, …
  waveHeight, // px of one channel; default 100
  timeScaleHeight, // px of the timescale strip; inside a root, 0 when the view has none
  barWidth, // default 1
  barGap, // default 0
  roundedBars, // default false
  progressBarWidth, // px of the playhead line; default 1
}: WaveformViewInfo = useWaveformViewInfo();
```

If you render `<WaveformViewInfoContext value={…}>` yourself, give it every field of `WaveformViewInfo` (`axis` is core's `timeAxis.create({ tempos, sampleRate, samplesPerPixel })`, made for the tempos of the `MusicalTimeContext` above and kept until one of these changes; `roundedBars` and `progressBarWidth` are required; `controls` and `zoomLevels` are no longer part of it). The defaults (`DEFAULT_WAVE_HEIGHT` 100, `DEFAULT_BAR_WIDTH` 1, `DEFAULT_BAR_GAP` 0) are exported by `@waveform-playlist/core`.

`Channel` steps from one bar to the next by `barWidth + barGap` rounded up to whole pixels, and at least 1 (core's `barStep`): a `barWidth + barGap` under 1 is drawn with a step of 1, and `barWidth={1.5}` draws a 1.5 px bar every 2 px. The bar keeps its `barWidth`.

`SpectrogramChannel` takes the background of its area from the theme key `spectrogramBackgroundColor` (`#000` without it). That background shows until the spectrogram has been drawn and where a chunk is not mounted. A new `waveHeight`, `length`, `offsetSamples` or `durationSamples` (a trim changes `durationSamples` and `length`, and from the left edge `offsetSamples` too) mounts new canvases: each old canvas's id goes to `onCanvasUnregister` first, then the new canvas to `onCanvasRegister` under the same id. During a trim the old canvas stays in the page, in its place in the audio, until the registration's `onDrawn` is called for the new one, or for 1.5 seconds when nothing calls it; steps made meanwhile are drawn together after it. Under several views of one provider, give each channel `getViewNumber`, a function that returns the view's number (`() => getViewNumber(scrollElementRef.current)`, with `getViewNumber` from `usePlaybackControls()` of `@waveform-playlist/browser`), and `getScrollContainer`, a function that returns the view's scrolling element: both are read when a canvas registers, the number ends the canvas id (`@2`), and the spectrogram provider draws the chunks on screen in that view first.

A `Clip` given `isPlaceholder` (the clip's audio is still loading) is drawn without drag and trim handles, its body (the channels) dimmed to the theme key `placeholderClipOpacity` (a number from 0 to 1; 0.5 when not set); the header keeps full opacity. A placeholder with no peaks to draw gets `<ClipPlaceholderBody />` as its child: a box over the clip's channel area in the colour of the waveform's bars (`waveFillColor`, `selectedWaveFillColor` with `isSelected`, `grey` when the theme gives no usable colour), carrying `data-clip-placeholder-body="true"`; the clip dims it, and it sets no opacity of its own.

## The timeline grid: `SmartGrid`

`SmartGrid` draws the timeline grid from the same ticks as `SmartScale`: a 1 px line at every tick of the time ruler, or under a `BeatsAndBarsProvider` in beats mode at every tick of the beats ruler, with a stripe on every other beat. Props: `durationMs` (the length of the timeline, as `SmartScale`'s), `width` and `height` in pixels. The lines and stripes are elements (1 CSS px lines), for the visible part of the timeline only. Its box carries `data-waveform-grid`; it is decorative (`aria-hidden`) and takes no pointer events. `@waveform-playlist/browser` draws it under the track rows for `<WaveformGrid />`; render it yourself only in a view built from these components, under the rows.

Its colours are the theme keys `gridMajorLineColor`, `gridMinorLineColor` and `gridHighlightColor` (the stripes; `transparent` for none), set in `defaultTheme` and `darkTheme` and optional in `WaveformTheme`: a theme without them gets `defaultTheme`'s. `gridSelectedTrackBackground` is the tint of a selected row over the grid. In forced colours the lines are `GrayText`, the minor ones dashed, and no stripe is drawn. Two props serve a grid of your own: `Track`'s `selectedBackgroundColor` (the background of a selected row, instead of `theme.selectedTrackBackground`) and `Clip`'s `backgroundColor` (a fill for the whole clip box, so a clip stays solid over the grid).

## Theming

Wrap your tree in styled-components' `ThemeProvider` with a `WaveformTheme` object — `defaultTheme` and `darkTheme` are exported as starting points and can be partially overridden:

```tsx
import { ThemeProvider } from 'styled-components';
import { defaultTheme } from '@waveform-playlist/ui-components';

<ThemeProvider theme={{ ...defaultTheme, waveOutlineColor: '#ff6600' }}>
  {/* playlist components */}
</ThemeProvider>;
```

The track controls (`Button`, `CloseButton`, `TrackMenu`'s button, the three buttons of `ReorderRail`, and `Slider`'s input) are pointer targets of at least 24 × 24 CSS px (WCAG 2.5.8; core's `MIN_TARGET_SIZE`). `TrackMenu` gives the focus back to its button when it closes on Escape or after a choice, and one press of Enter on `CloseButton`, or on `Button` and `BaseControlButton` with `aria-pressed` (a toggle), is one click, however long it is held. The other buttons repeat, as the move buttons of `ReorderRail` do: for one of your own whose repeat does harm, pass core's `ignoreHeldEnter` as `onKeyDown`.

The track-control `Button`'s `danger` and `info` variants (a pressed Mute and Solo) are filled with `muteButtonColor` and `soloButtonColor` under `pressedButtonTextColor`, and keep the fill under the pointer; `CloseButton` is `textColorMuted` at rest and `removeButtonHoverColor` under the pointer; `ClipBoundary` (a clip's trim handle) draws a line of `clipBoundaryColor` on the clip's edge, 2 px under the pointer and 4 px while dragged, with nothing beside it, over the clip header; a custom dark theme sets the key. These keys are optional in `WaveformTheme`, set in both built-in themes, and a theme without one gets `defaultTheme`'s. `FadeOverlay` (a clip's fade) draws a see-through `fadeOverlayColor` fill above the curve and a 1 px line along it in `fadeCurveColor`, an optional key the built-in themes leave out, else `clipBoundaryColor`.

`@waveform-playlist/browser`'s `WebAudioProvider` sets this up for you via its own `theme` prop — you only need `ThemeProvider` directly when using `ui-components` outside that provider.

## Examples & Documentation

Full guides, API reference, and live examples: [naomiaro.github.io/waveform-playlist](https://naomiaro.github.io/waveform-playlist/)

## License

MIT
