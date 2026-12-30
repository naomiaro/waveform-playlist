---
sidebar_position: 8
description: 'Customize Waveform Playlist appearance with theme tokens, dark mode, and styled-components'
---

# Theming

Customize the appearance of Waveform Playlist with the built-in theming system.

## Theme Structure

Themes are applied at the provider level, under both `WebAudioProvider` and `MediaElementProvider`:

```tsx
import { WebAudioProvider, Waveform } from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';

const myTheme = {
  waveOutlineColor: '#005BBB',
  waveFillColor: '#FFD500',
  playheadColor: '#ff0000',
  // ... more properties
};

function ThemedPlaylist() {
  const createAdapter = useToneAdapter();
  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter} theme={myTheme}>
      <Waveform />
    </WebAudioProvider>
  );
}
```

The theme is a provider prop and not one of the [view options](/docs/react/guides/composing-the-view#view-options): it is not an option of one view. The transport controls, the checkboxes and the annotation list are drawn outside a view and read it too.

The provider renders styled-components' `ThemeProvider` with `{ ...defaultTheme, ...theme }`, where a key of `theme` given as `undefined` or `null` keeps the default value. styled-components merges that object over the theme of a `ThemeProvider` above it, so a `ThemeProvider` of your application above the library's provider cannot set a key that `defaultTheme` defines: inside the provider those keys come from `defaultTheme` and the `theme` prop. Pass them in the `theme` prop. Keys of your own theme that `defaultTheme` does not define stay readable below the provider.

## Built-in Themes

### Light Theme (Default)

```tsx
import { defaultTheme } from '@waveform-playlist/ui-components';

// defaultTheme values
const lightTheme = {
  waveformDrawMode: 'inverted',
  waveOutlineColor: '#ffffff',
  waveFillColor: '#1a7f8e',
  waveProgressColor: 'rgba(0, 0, 0, 0.10)',
  selectedWaveOutlineColor: '#ffffff',
  selectedWaveFillColor: '#00a1c1',
  selectedTrackControlsBackground: '#d9e9ff',
  selectedTrackBackground: '#e8f0fe',
  selectedTrackIndicatorColor: '#00357a',
  gridMajorLineColor: 'rgba(0, 0, 0, 0.14)',
  gridMinorLineColor: 'rgba(0, 0, 0, 0.07)',
  gridHighlightColor: 'rgba(0, 0, 0, 0.03)',
  gridSelectedTrackBackground: 'rgba(0, 112, 224, 0.08)',
  timeColor: '#000',
  timescaleBackgroundColor: '#fff',
  playheadColor: '#f00',
  selectionColor: 'rgba(255, 105, 180, 0.7)',
  loopRegionColor: 'rgba(59, 130, 246, 0.3)',
  loopMarkerColor: '#3b82f6',
  clipHeaderBackgroundColor: 'rgba(0, 0, 0, 0.1)',
  clipHeaderBorderColor: 'rgba(0, 0, 0, 0.2)',
  clipHeaderTextColor: '#333',
  clipHeaderFontFamily: 'inherit',
  selectedClipHeaderBackgroundColor: '#b3d9ff',
  fadeOverlayColor: 'rgba(0, 0, 0, 0.4)',
  clipBoundaryColor: '#000000',
  backgroundColor: '#ffffff',
  surfaceColor: '#f5f5f5',
  borderColor: '#ddd',
  textColor: '#333',
  textColorMuted: '#666',
  inputBackground: '#ffffff',
  inputBorder: '#ccc',
  inputText: '#333',
  inputPlaceholder: '#767676',
  inputFocusBorder: '#0066cc',
  buttonBackground: '#0070e0',
  buttonText: '#ffffff',
  buttonBorder: '#005bb5',
  buttonHoverBackground: '#005bb5',
  muteButtonColor: '#dc3545',
  soloButtonColor: '#128293',
  pressedButtonTextColor: '#ffffff',
  removeButtonHoverColor: '#dc3545',
  sliderTrackColor: '#767676',
  sliderThumbColor: '#946800',
  annotationBoxBackground: 'rgba(255, 255, 255, 0.85)',
  annotationBoxActiveBackground: 'rgba(255, 255, 255, 0.95)',
  annotationBoxHoverBackground: 'rgba(255, 255, 255, 0.98)',
  annotationBoxBorder: '#ff9800',
  annotationBoxActiveBorder: '#d67600',
  annotationLabelColor: '#2a2a2a',
  annotationResizeHandleColor: 'rgba(0, 0, 0, 0.4)',
  annotationResizeHandleActiveColor: 'rgba(0, 0, 0, 0.8)',
  annotationTextItemHoverBackground: 'rgba(0, 0, 0, 0.03)',
  annotationTextItemActiveColor: '#ff9800',
  pianoRollNoteColor: '#276565',
  pianoRollBackgroundColor: '#f4f4f8',
  pianoRollSelectedBackgroundColor: '#c2dcff',
  spectrogramBackgroundColor: '#000',
  borderRadius: '4px',
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, sans-serif',
  fontSize: '14px',
  fontSizeSmall: '12px',
};
```

### Dark Theme

```tsx
import { darkTheme } from '@waveform-playlist/ui-components';

// darkTheme values
const dark = {
  waveformDrawMode: 'inverted',
  waveOutlineColor: '#ffb15e',
  waveFillColor: '#000000',
  waveProgressColor: 'rgba(100, 70, 40, 0.4)',
  selectedWaveFillColor: '#000000',
  selectedWaveOutlineColor: '#ffdca8',
  selectedTrackControlsBackground: '#2a2218',
  selectedTrackBackground: '#ffdca8',
  selectedTrackIndicatorColor: '#c4530f',
  gridMajorLineColor: 'rgba(0, 0, 0, 0.24)',
  gridMinorLineColor: 'rgba(0, 0, 0, 0.12)',
  gridHighlightColor: 'rgba(0, 0, 0, 0.05)',
  gridSelectedTrackBackground: 'rgba(255, 255, 255, 0.40)',
  timeColor: '#d8c0a8',
  timescaleBackgroundColor: '#1a1612',
  playheadColor: '#3a8838',
  selectionColor: 'rgba(60, 140, 58, 0.6)',
  loopRegionColor: 'rgba(96, 165, 250, 0.35)',
  loopMarkerColor: '#60a5fa',
  clipHeaderBackgroundColor: '#14100c',
  clipHeaderBorderColor: 'rgba(200, 160, 120, 0.25)',
  clipHeaderTextColor: '#d8c0a8',
  clipHeaderFontFamily: 'inherit',
  selectedClipHeaderBackgroundColor: '#24180e',
  fadeOverlayColor: 'rgba(200, 100, 80, 0.5)',
  clipBoundaryColor: '#b44709',
  backgroundColor: '#1e1e1e',
  surfaceColor: '#2d2d2d',
  borderColor: '#444',
  textColor: '#e0e0e0',
  textColorMuted: '#999',
  inputBackground: '#2d2d2d',
  inputBorder: '#555',
  inputText: '#e0e0e0',
  inputPlaceholder: '#999',
  inputFocusBorder: '#4A9EFF',
  buttonBackground: '#63C75F',
  buttonText: '#0a0a0f',
  buttonBorder: '#52b84e',
  buttonHoverBackground: '#78d074',
  muteButtonColor: '#d08070',
  soloButtonColor: '#63c75f',
  pressedButtonTextColor: '#0a0a0f',
  removeButtonHoverColor: '#d08070',
  sliderTrackColor: '#808080',
  sliderThumbColor: '#f0c040',
  annotationBoxBackground: 'rgba(40, 32, 24, 0.9)',
  annotationBoxActiveBackground: 'rgba(50, 40, 30, 0.95)',
  annotationBoxHoverBackground: 'rgba(60, 48, 36, 0.98)',
  annotationBoxBorder: '#ff9800',
  annotationBoxActiveBorder: '#d4a87c',
  annotationLabelColor: '#d8c0a8',
  annotationResizeHandleColor: 'rgba(200, 160, 120, 0.5)',
  annotationResizeHandleActiveColor: 'rgba(220, 180, 140, 0.8)',
  annotationTextItemHoverBackground: 'rgba(200, 160, 120, 0.08)',
  annotationTextItemActiveColor: '#ff9800',
  pianoRollNoteColor: '#ffb15e',
  pianoRollBackgroundColor: '#0d0d14',
  pianoRollSelectedBackgroundColor: '#2b1a08',
  spectrogramBackgroundColor: '#000',
  borderRadius: '4px',
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, sans-serif',
  fontSize: '14px',
  fontSizeSmall: '12px',
};
```

## Partial Themes

You can provide partial themes that override only specific properties:

```tsx
const customTheme = {
  waveFillColor: '#00ff00',     // Only change waveform fill
  playheadColor: '#ff00ff',     // And playhead color
};

// Other properties use defaults
const createAdapter = useToneAdapter();
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter} theme={customTheme}>
```

A key given as `undefined` or `null` is not given: it keeps the default theme's value.

## Track Buttons and Trim Handles

A pressed Mute is a solid fill of `muteButtonColor` and a pressed Solo one of `soloButtonColor`, with the word in `pressedButtonTextColor`; under the pointer they keep that fill, as `<daw-editor>`'s do. Each fill should be at least 3:1 against `surfaceColor` and `selectedTrackControlsBackground` (the track controls' backgrounds), and the word at least 4.5:1 on each fill. The remove-track button's glyph is `textColorMuted` at rest and `removeButtonHoverColor` under the pointer.

A clip's trim handles draw nothing at rest. Under the pointer a handle draws a solid line of `clipBoundaryColor` on the clip's edge, 2 px wide, and while dragged the same line 4 px wide (core's `CLIP_BOUNDARY_LINE_WIDTH` and `CLIP_BOUNDARY_DRAG_LINE_WIDTH`); nothing is drawn beside it. The handle is drawn over the clip header. The line has to stand out against the clip on its inner side: pick a colour at least 3:1 against everything a clip draws there, which is the colours around and of the bars (`waveOutlineColor`, `waveFillColor` and the selected ones), the bars' played part (`waveProgressColor` over the bars), the clip header, and in a MIDI clip `pianoRollBackgroundColor`, `pianoRollSelectedBackgroundColor` and `pianoRollNoteColor`. In each built-in theme those colours are chosen for that: in the light theme a black line on a white waveform with teal bars and a light piano roll, in the dark theme a burnt-orange line between a bright incandescent-amber waveform background and black bars, with the clip header an opaque near-black. Its outer side borders what is outside the clip (the row, the grid, the next clip) and is not held to 3:1: a beats-and-bars grid's stripes and lines can come close to the line's colour. A spectrogram is not covered: its colour map runs from dark to light, so no one colour stands out against all of it. In forced colours the line is `Highlight` (core's `FORCED_SYSTEM_COLORS.clipBoundary`).

A custom theme with dark clips sets `clipBoundaryColor`: without it the line is `defaultTheme`'s black, which cannot be seen on them. No colour reaches 3:1 against a dark and a light colour less than about 9:1 apart, so a theme whose waveform background and clip header are closer than that leaves the line under 3:1 against one of them; move them apart, as the built-in themes do.

The five keys are optional in `WaveformTheme`: a theme without one gets `defaultTheme`'s value.

A clip's fades (`<WaveformFades />`) draw a see-through fill of `fadeOverlayColor` above the fade curve and a 1 px line along it. The fill alone is under 3:1 against what it covers; the line shows the curve. It is `fadeCurveColor`, an optional key the built-in themes do not set, and without it `clipBoundaryColor`, which they hold to 3:1 against what a clip draws below the curve (the waveform, its played part, the piano roll). Above the curve is the fill, which is not held to 3:1, as the trim handle's outer side is not. In forced colours both are `GrayText` (core's `FORCED_SYSTEM_COLORS.fade`).

A track's Volume and Pan sliders draw their track in `sliderTrackColor` and their thumb in `sliderThumbColor`, ringed with `inputBackground`. The track shows the slider's extent and the thumb its value, so each should be at least 3:1 against what is next to it (WCAG 1.4.11): the track against `surfaceColor`, `selectedTrackControlsBackground` and `inputBackground`, the thumb against `inputBackground` (its ring). The speaker icons and the L and R beside them are drawn in `textColor`.

## The Selected Track

In the multitrack view the selected track has a mark in `selectedTrackIndicatorColor`: a bar 4 px wide at the start of its controls, and a line 2 px high along the top and the bottom of the whole track, controls and timeline row alike (core's `SELECTED_TRACK_BAR_WIDTH` and `SELECTED_TRACK_LINE_WIDTH`), as `<daw-editor>` draws it. It is drawn over the content and takes no pointer events, so nothing moves and a press reaches what is under it. The track's background also changes (`selectedTrackControlsBackground`, `selectedTrackBackground`, `selectedWaveOutlineColor`, `selectedClipHeaderBackgroundColor`, and for a MIDI track `pianoRollSelectedBackgroundColor`), but those tints are close to the unselected colours, so do not rely on them alone (WCAG 1.4.1 and 1.4.11). `MediaElementWaveform` has one track and draws no mark.

Pick a mark at least 3:1 against the backgrounds just named and against the bars (`selectedWaveFillColor`); the built-in themes' are. Where a line crosses a MIDI note, a fade or a spectrogram it can be under 3:1; the bar on the controls crosses none of them. Its outer side borders the track above or below and is not held to 3:1. `transparent` turns it off, except in forced colours.

The notes of a MIDI clip keep `pianoRollNoteColor` when the track is selected; the background changes. Keep the notes 3:1 against both backgrounds. A quiet note is drawn fainter (its velocity is its opacity), so it is under that.

Both keys are optional, and a theme without one gets `defaultTheme`'s value, which is for a light page: **a custom dark theme sets both**, or its mark is a dark blue and its selected MIDI clips are light blue. A theme spread from `darkTheme` has them.

```tsx
// A dark theme that is not spread from darkTheme
const theme = {
  ...myDarkColours,
  selectedTrackIndicatorColor: '#c4530f',
  pianoRollSelectedBackgroundColor: '#2b1a08',
};
```

For a screen reader, a track's controls are a group named after the track, and the selected track's group has `aria-current="true"`.

## The Selected Clip

While clips can be edited, the [selected clip](./editing-clips.md#select-a-clip) has a mark, a line 2 px wide around it in `selectedClipIndicatorColor`. The key is optional: without it the mark is `selectedTrackIndicatorColor`, and what is said of that colour above holds for this one. `transparent` turns the mark off, except in forced colours. The focus ring of a focused clip is drawn inside the mark.

## Focus Ring

A control with keyboard focus has a solid ring 3 px wide in `textColor` (core's `FOCUS_RING_WIDTH`), as in `<daw-editor>`; there is no key for the ring alone. Keep `textColor` at least 3:1 (WCAG 1.4.11) against what is around the controls: the page, `surfaceColor`, `selectedTrackControlsBackground` and `backgroundColor`. A clip, an annotation box and the timeline's scroll area have the same ring, drawn inside them, with a black or white edge 1 px wide on each side, whichever contrasts more with `textColor`, so it can be seen where `textColor` is close to a waveform's colours; line and edge together are 3:1 against every colour when they are 9:1 apart. A button that cannot act for now (`aria-disabled`, which keeps it in the Tab order) is dimmed through its colours, not an `opacity`, so its ring stays at full strength; an element you pass into it as children (an icon) is dimmed by an opacity of its own. The ring is 2 px outside a button, a select or an input (core's `TOGGLE_FOCUS_RING_OFFSET`), where it borders the page rather than the fill; a slider outside a track's panel (the master volume) has it 6 px off its line, and the track's sliders, remove button, menu button and reorder buttons draw it inside the control, where the edge of the panel does not cut it. In forced colours the ring is `Highlight`, or `CanvasText` on the buttons at the edge of a track's panel. `inputFocusBorder` is the border colour of a focused text input or select, drawn as well as the ring, and the `accent-color` of the checkboxes. To restyle a control's ring, write a `:focus-visible` rule of your own, with an `outline` (forced colours keep an outline and drop a `box-shadow`) at least 3:1 against what is next to it (WCAG 1.4.11).

## Docusaurus Integration

Automatically sync with Docusaurus theme:

```tsx
import { useColorMode } from '@docusaurus/theme-common';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { defaultTheme, darkTheme } from '@waveform-playlist/ui-components';

function DocusaurusExample() {
  const createAdapter = useToneAdapter();
  const { colorMode } = useColorMode();
  const theme = colorMode === 'dark' ? darkTheme : defaultTheme;

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter} theme={theme}>
      <Waveform />
    </WebAudioProvider>
  );
}
```

## Custom Theme Hook

Create a reusable theme hook:

```tsx
import { useMemo } from 'react';
import { defaultTheme, darkTheme } from '@waveform-playlist/ui-components';

function useCustomTheme(isDark: boolean) {
  return useMemo(() => {
    const base = isDark ? darkTheme : defaultTheme;
    return {
      ...base,
      // Custom overrides
      playheadColor: '#00ff00',
      selectionColor: 'rgba(0, 255, 0, 0.3)',
    };
  }, [isDark]);
}
```

## CSS Variables Integration (Advanced)

The library doesn't provide built-in CSS variables, but you can create your own CSS variable-based theme for dynamic theming without JavaScript:

```tsx
// Define a theme that references your CSS variables
const cssVarTheme = {
  waveOutlineColor: 'var(--wfpl-wave-outline, #005BBB)',
  waveFillColor: 'var(--wfpl-wave-fill, #FFD500)',
  playheadColor: 'var(--wfpl-playhead, #ff0000)',
  selectionColor: 'var(--wfpl-selection, rgba(255, 105, 180, 0.7))',
};

// Then define the CSS variables in your stylesheet
```

```css
/* In your CSS */
:root {
  --wfpl-wave-outline: #005bbb;
  --wfpl-wave-fill: #ffd500;
  --wfpl-playhead: #ff0000;
}

:root[data-theme='dark'] {
  --wfpl-wave-outline: #4a9eff;
  --wfpl-wave-fill: #ffd500;
  --wfpl-playhead: #ff4444;
}
```

This approach allows theme switching without re-rendering the React component tree.

## Complete Theme Example

```tsx
import { PlayPauseButton, StopButton } from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  Waveform,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';

const oceanTheme = {
  // Waveform
  waveOutlineColor: '#023e8a',
  waveFillColor: '#0077b6',
  waveProgressColor: '#ff6b6b',
  selectedWaveOutlineColor: '#00b4d8',
  selectedWaveFillColor: '#48cae4',

  // Track controls
  selectedTrackControlsBackground: '#90e0ef',

  // Clip headers
  clipHeaderBackgroundColor: '#ade8f4',
  clipHeaderBorderColor: '#48cae4',
  clipHeaderTextColor: '#023e8a',
  clipHeaderFontFamily: '"Courier New", monospace', // Custom font
  selectedClipHeaderBackgroundColor: '#48cae4',

  // Playhead and selection
  playheadColor: '#ff6b6b',
  selectionColor: 'rgba(0, 119, 182, 0.3)',

  // Timeline
  timeColor: '#03045e',
  timescaleBackgroundColor: '#caf0f8',

  // UI
  backgroundColor: '#e8f4f8',
  surfaceColor: '#caf0f8',
  textColor: '#03045e',

  // Trim handle line, against the clip on its inner side: black is the best
  // one colour, but only 2.06:1 against waveOutlineColor (#023e8a), 4.31:1
  // or more against the rest. No colour reaches 3:1 against both #023e8a
  // and the clip header (#ade8f4), which are 7.6:1 apart.
  clipBoundaryColor: '#000000',
};

function OceanThemedPlaylist() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/track.mp3', name: 'Track' }),
  ]);

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter} theme={oceanTheme}>
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
        <PlayPauseButton />
        <StopButton />
      </div>
      <Waveform />
    </WebAudioProvider>
  );
}
```

## Full Theme Type Definition

From `packages/ui-components/src/wfpl-theme.ts`. `WaveformColor` is a string or a gradient (see [Gradient Colors](#gradient-colors)). The optional keys have a fallback in the component that reads them: `spectrogramBackgroundColor` is the background of the area a spectrogram is drawn in. It is what shows until the spectrogram has been drawn and where a part of it is not mounted; a drawn spectrogram is opaque and covers it. It is `#000` in both built-in themes and when the key is missing. `placeholderClipOpacity` is the opacity of the body of a `Clip` drawn with `isPlaceholder` (a clip whose audio or notes are still loading): its channels, not its header, which stays at full opacity so its name keeps the contrast of a loaded clip's; neither built-in theme sets it, and it is 0.5 when the key is missing or is not a number from 0 to 1. `WebAudioProvider` draws a placeholder for a clip still loading that has a `duration` or `waveformData` ([Loading Audio](./loading-audio.md)). `timeMinorTickColor` and `timeMinorLabelColor` colour the timescale's minor ticks and labels; neither built-in theme sets them, and when a key is missing the timescale draws them in `timeColor` faded (ticks at 60 % opacity, labels at 75 %). Set them for solid colours, for example where the faded colour does not have enough contrast with `timescaleBackgroundColor`. In forced colours (a high-contrast theme) the timescale's ticks are drawn in the system text colour and its labels are not faded, whatever the theme says.

```typescript
import type { WaveformDrawMode } from '@waveform-playlist/core'; // 'inverted' | 'normal'

interface WaveformTheme {
  // Waveform drawing mode - controls how colors are applied
  waveformDrawMode?: WaveformDrawMode;

  // Waveform colors - can be solid colors or gradients
  waveOutlineColor: WaveformColor;
  waveFillColor: WaveformColor;
  waveProgressColor: string; // Progress stays solid for simplicity

  // Selected track colors - can also be gradients
  selectedWaveOutlineColor: WaveformColor;
  selectedWaveFillColor: WaveformColor;
  selectedTrackControlsBackground: string;
  selectedTrackBackground: string;
  /** The mark of the selected track: a bar on its controls, and a line above and below the track. */
  selectedTrackIndicatorColor?: string;
  /** The mark of the selected clip, a line around it. Default: `selectedTrackIndicatorColor`. */
  selectedClipIndicatorColor?: string;

  // Timeline grid (every key optional; `transparent` turns that part off)
  /** Major grid lines (bars, or the major unit of the time grid). */
  gridMajorLineColor?: string;
  /** Minor grid lines (beats, or the minor unit of the time grid). */
  gridMinorLineColor?: string;
  /** The stripe over alternate grid units. `transparent` turns the stripes off. */
  gridHighlightColor?: string;
  /** The tint over the grid on a selected track. `transparent` turns the tint off. */
  gridSelectedTrackBackground?: string;

  // Timescale colors
  /** Major ticks and major labels of the timescale. */
  timeColor: string;
  /** Minor and finest ticks of the timescale. Unset: `timeColor` at 60 % opacity. */
  timeMinorTickColor?: string;
  /** Minor labels of the timescale. Unset: `timeColor` at 75 % opacity. */
  timeMinorLabelColor?: string;
  timescaleBackgroundColor: string;

  // Playback UI colors
  playheadColor: string;
  /**
   * The 1 px edge on each side of the playhead line, which keeps it visible on
   * a waveform of its own brightness. Unset or empty: black or white,
   * whichever contrasts more with `playheadColor`. `transparent` turns it off.
   */
  playheadEdgeColor?: string;
  selectionColor: string;

  // Loop region colors (Audacity-style loop markers)
  loopRegionColor: string;
  loopMarkerColor: string;

  // Clip header colors (for multi-clip editing)
  clipHeaderBackgroundColor: string;
  clipHeaderBorderColor: string;
  clipHeaderTextColor: string;
  clipHeaderFontFamily: string;

  // Selected clip header colors
  selectedClipHeaderBackgroundColor: string;

  /** The see-through fill over a clip's faded part (`<WaveformFades />`), above its fade curve. */
  fadeOverlayColor: string;
  /**
   * The 1 px line along a clip's fade curve (`<WaveformFades />`). Pick a
   * colour 3:1 against what a clip draws below the curve (the waveform, the
   * played part, the piano roll). Optional; missing or empty, it is the
   * theme's `clipBoundaryColor`, whose built-in values are held to that.
   */
  fadeCurveColor?: string;

  /**
   * A clip's trim handles: a line of this colour on the clip's edge, 2 px
   * under the pointer and 4 px while dragged (core's
   * `CLIP_BOUNDARY_LINE_WIDTH` and `CLIP_BOUNDARY_DRAG_LINE_WIDTH`), with
   * nothing drawn beside it. Pick a colour 3:1 against everything a clip
   * draws under it: both waveform colours, the selected ones, the played
   * part, the clip header and the piano roll. A dark theme sets it: the
   * fallback is `defaultTheme`'s black. Optional; missing or empty, it is
   * `defaultTheme`'s.
   */
  clipBoundaryColor?: string;

  // UI component colors
  /** The background of the annotation text box, under its `textColor` and `textColorMuted` text, and the hover text of an unpressed track-control button (Mute, Solo), drawn on a `textColor` fill. Keep it opaque. */
  backgroundColor: string;
  surfaceColor: string;
  borderColor: string;
  textColor: string;
  textColorMuted: string;

  // Interactive element colors
  inputBackground: string;
  inputBorder: string;
  inputText: string;
  inputPlaceholder: string;
  /**
   * The border of a focused text input or select, and the checkboxes' `accent-color`.
   * The focus ring is drawn in `textColor`.
   */
  inputFocusBorder: string;

  // Button colors
  /** The fill of a button. In a toggle that is off (`LoopButton`), the colour of its word and frame: a plain colour, not a gradient. */
  buttonBackground: string;
  /** The word of a button. In a toggle that is off, its background. */
  buttonText: string;
  buttonBorder: string;
  buttonHoverBackground: string;

  // Track-control buttons (each optional, so a complete theme object written
  // before the key existed still type-checks; without it, `defaultTheme`'s)
  /** The fill and border of a pressed Mute button, kept under the pointer. At least 3:1 against the track controls' backgrounds. */
  muteButtonColor?: string;
  /** The fill and border of a pressed Solo button, kept under the pointer. At least 3:1 against the track controls' backgrounds. */
  soloButtonColor?: string;
  /** The word on a pressed Mute or Solo fill: at least 4.5:1 on both. */
  pressedButtonTextColor?: string;
  /** The remove-track button's glyph under the pointer (at rest it is `textColorMuted`). */
  removeButtonHoverColor?: string;

  // Slider colors
  sliderTrackColor: string;
  sliderThumbColor: string;

  // Annotation colors
  annotationBoxBackground: string;
  annotationBoxActiveBackground: string;
  annotationBoxHoverBackground: string;
  annotationBoxBorder: string;
  annotationBoxActiveBorder: string;
  annotationLabelColor: string;
  annotationResizeHandleColor: string;
  annotationResizeHandleActiveColor: string;
  annotationTextItemHoverBackground: string;
  /**
   * The active row of the annotation list (its edge, tint and glow).
   * Optional, so a complete theme object written before
   * the key existed still type-checks; without it the colour is `#ff9800`.
   */
  annotationTextItemActiveColor?: string;
  /**
   * The background of the box the playhead is in while playing, when it is
   * not the selected box. Optional; without it, the box colour mixed 30%
   * into `annotationBoxBackground`.
   */
  annotationBoxPlayingBackground?: string;
  /**
   * The background of the list row the playhead is in while playing, when it
   * is not the selected row. Optional; without it, the active colour at 8%.
   */
  annotationTextItemPlayingBackground?: string;

  // Tracks area background (falls back to waveOutlineColor when unset)
  tracksBackgroundColor?: string;

  // Piano roll colors (MIDI visualization)
  pianoRollNoteColor: string;
  pianoRollBackgroundColor: string;
  /** A MIDI clip's background on the selected track, and the row beside it. */
  pianoRollSelectedBackgroundColor?: string;

  /**
   * Background behind a spectrogram. Optional so that a complete theme
   * object written before the key existed still type-checks; without it the
   * colour is `#000`.
   */
  spectrogramBackgroundColor?: string;

  /**
   * Opacity (0 to 1) of the body of a clip whose audio or notes are still loading
   * (`Clip` with `isPlaceholder`); its header keeps full opacity. Optional;
   * without it, or with a value that is not a number from 0 to 1, the
   * opacity is 0.5.
   */
  placeholderClipOpacity?: number;

  // Spacing and sizing
  borderRadius: string;
  fontFamily: string;
  fontSize: string;
  fontSizeSmall: string;
}
```

## The Timeline Grid

`<WaveformGrid />` ([Composing the View](/docs/react/guides/composing-the-view#the-parts)) draws a grid under the track rows, at the ruler's ticks. Four optional theme keys colour it, and both built-in themes set them:

| Key                           | Colours                                                                             | Light                     | Dark                        |
| ----------------------------- | ----------------------------------------------------------------------------------- | ------------------------- | --------------------------- |
| `gridMajorLineColor`          | the lines at major ticks (bars, or the labelled time ticks)                         | `rgba(0, 0, 0, 0.14)`     | `rgba(0, 0, 0, 0.24)`       |
| `gridMinorLineColor`          | the lines at the other ticks                                                        | `rgba(0, 0, 0, 0.07)`     | `rgba(0, 0, 0, 0.12)`       |
| `gridHighlightColor`          | the stripe on every other beat (beats mode only)                                    | `rgba(0, 0, 0, 0.03)`     | `rgba(0, 0, 0, 0.05)`       |
| `gridSelectedTrackBackground` | the row of the selected track, over the grid (instead of `selectedTrackBackground`) | `rgba(0, 112, 224, 0.08)` | `rgba(255, 255, 255, 0.40)` |

The lines are 1 CSS pixel wide; the colours decide how strong the grid looks. Behind the grid is the tracks area's background (`tracksBackgroundColor`, else `waveOutlineColor`): white in the light theme and amber in the dark one, which is why both themes draw dark lines. While the grid is drawn the rows have no background of their own, so it shows in the gaps between clips; each clip keeps the colour its row has without the grid. A theme without a grid key gets the light theme's value for it. `transparent` turns a part off: no stripes with `gridHighlightColor: 'transparent'`, and no tint on the selected row with `gridSelectedTrackBackground: 'transparent'` (its clips still show it is selected).

```tsx
const createAdapter = useToneAdapter();
<WebAudioProvider
  arrangement={arrangement}
  createAdapter={createAdapter}
  theme={{ gridHighlightColor: 'transparent', gridMajorLineColor: 'rgba(0, 0, 0, 0.3)' }}
>
  {/* a composition with <WaveformGrid /> in its <WaveformTracks> */}
</WebAudioProvider>;
```

The selected row's tint is faint; the [mark of the selected track](#the-selected-track) is drawn over the row with the grid too, also for an empty track. In forced colours the lines are drawn in `GrayText` (see [Forced Colors](#forced-colors-high-contrast)).

## Playback Progress Styling

You have two visual indicators for playback position:

1. **Playhead** (`playheadColor`) - A vertical line showing the current position
2. **Progress fill** (`waveProgressColor`) - Fills behind the played portion of the waveform (SoundCloud-style)

You can customize how these appear:

```tsx
// Both visible (default) - playhead line + colored progress fill
const bothVisible = {
  playheadColor: '#ff0000',
  waveProgressColor: 'orange',
};

// Playhead only - set progress same as background
const playheadOnly = {
  playheadColor: '#333333',
  waveProgressColor: '#f0f0f0', // Same as waveFillColor
  waveFillColor: '#f0f0f0',
};

// Progress only - a transparent playhead line
const progressOnly = {
  playheadColor: 'transparent',
  waveProgressColor: 'orange',
};
```

The playhead line has a 1 px edge on each side, so that it shows on a waveform of its own brightness: black or white, whichever contrasts more with `playheadColor`. Set `playheadEdgeColor` for another colour, or to `transparent` for the line alone. A transparent `playheadColor` has no edge, and a gradient gets none by itself: set `playheadEdgeColor` with it. The line and its edge together are 3:1 against every background, a spectrogram included, when they are at least 9:1 apart: `#960000` and darker with the white edge it gets, `#63c75f` and brighter with its black one. The default colours are less far apart, so on some shades of a spectrogram and on a few thin parts of the view (the edge of a header, the mark of the selected track) both can be under 3:1.

A transparent `playheadColor` hides the line only outside forced colours. In forced colours the progress fill cannot be seen (the browser forces its background to the page colour), so the playhead stays a `Highlight` line whatever its theme colour: it is then the only mark of the position (see [Forced Colors](#forced-colors-high-contrast)). To draw no playhead at all, leave `<WaveformPlayhead>` out of the view ([Composing the View](/docs/react/guides/composing-the-view)).

See the [Styling Example](/examples/styling) for live demonstrations.

## Gradient Colors

Waveform colors support both solid colors and linear gradients:

```tsx
const gradientTheme = {
  // Solid color (string)
  waveFillColor: '#1a1612',

  // Gradient color (object)
  waveOutlineColor: {
    type: 'linear',
    direction: 'vertical', // 'vertical' or 'horizontal'
    stops: [
      { offset: 0, color: '#d4a574' },
      { offset: 0.5, color: '#c49a6c' },
      { offset: 1, color: '#d4a574' },
    ],
  },
};
```

### Gradient Color Type

```typescript
type WaveformColor =
  | string
  | {
      type: 'linear';
      direction: 'vertical' | 'horizontal';
      stops: Array<{
        offset: number; // 0 to 1
        color: string;
      }>;
    };
```

The following properties support gradients:

- `waveOutlineColor` / `selectedWaveOutlineColor`
- `waveFillColor` / `selectedWaveFillColor`

`waveProgressColor` is a plain colour string.

:::warning Gradients and Scrolling
Gradient colors work best for **non-scrolling waveforms** (single tracks that fit in the viewport). When using `automaticScroll` or horizontal scrolling, gradients will scroll with the content, which can look unnatural since the gradient position shifts as you scroll.

For scrolling playlists, prefer solid colors instead.
:::

## Forced Colors (High Contrast)

When the user's system shows pages in forced colours (a high-contrast theme; the `forced-colors: active` media query), the browser replaces the colours of elements with the system palette, but it does not change what a canvas draws, and it gives an element's background the page colour. So in forced colours the editor draws its waveform, MIDI and timescale canvases, the grid's lines, the playhead, the selection, the loop region, the fades, the trim handles and the mark of the selected track in system colours of its own, and these theme keys are not read:

| Part            | In forced colours                                                                                                                                                                                                                                                                           | Theme keys not read                                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Waveform bars   | `CanvasText`, solid, on a selected track too. The rest of the canvas is transparent, so the page colour shows around the bars. The played part is not shaded.                                                                                                                               | `waveformDrawMode`, `waveOutlineColor`, `waveFillColor` (gradients too), `waveProgressColor`, `selectedWaveOutlineColor`, `selectedWaveFillColor` |
| MIDI notes      | `CanvasText`, solid (the velocity is not shown)                                                                                                                                                                                                                                             | `pianoRollNoteColor`                                                                                                                              |
| Timescale ticks | `CanvasText`, every tier; the labels are not faded                                                                                                                                                                                                                                          | `timeColor`, `timeMinorTickColor`, `timeMinorLabelColor`                                                                                          |
| Playhead        | A solid `Highlight` line with no edge (and `Highlight` marker for `PlayheadWithMarker`), also when `playheadColor` is `transparent`: leave `<WaveformPlayhead>` out to draw none                                                                                                            | `playheadColor`                                                                                                                                   |
| Selection       | A see-through `Highlight` fill with 2 px solid `Highlight` edges at its start and end                                                                                                                                                                                                       | `selectionColor`                                                                                                                                  |
| Loop region     | The same see-through fill, with dashed 2 px `Highlight` edges and `Highlight` triangles: the shape tells it from the selection                                                                                                                                                              | `loopRegionColor`, `loopMarkerColor`                                                                                                              |
| Grid lines      | `GrayText`, the major lines solid and the others dashed; no stripes                                                                                                                                                                                                                         | `gridMajorLineColor`, `gridMinorLineColor`, `gridHighlightColor`                                                                                  |
| Fades           | A see-through `GrayText` fill over the faded part, with a solid 1 px `GrayText` line along the fade curve                                                                                                                                                                                   | `fadeOverlayColor`, `fadeCurveColor` (and `FadeOverlay`'s `color` prop)                                                                           |
| Trim handles    | A `Highlight` line on the clip's edge, 2 px under the pointer, 4 px while dragged                                                                                                                                                                                                           | `clipBoundaryColor`                                                                                                                               |
| Track buttons   | A pressed Mute or Solo is a `Highlight` fill under its word in `HighlightText`. An unavailable button (`aria-disabled`) has `GrayText` text and border; a pressed Mute that is unavailable (while a take records onto its track) is a `GrayText` fill and border under its word in `Canvas` | `muteButtonColor`, `soloButtonColor`, `pressedButtonTextColor`                                                                                    |
| Selected track  | The bar at the start of its controls, 6 px wide, and the lines above and below the track, in `Highlight`. The tints disappear                                                                                                                                                               | `selectedTrackIndicatorColor`                                                                                                                     |
| Selected clip   | A line around it, 4 px wide, in `Highlight`                                                                                                                                                                                                                                                 |
| Focus ring      | `Highlight`, 3 px wide, without the edges of a clip's; 2 px on a slider, a select and a pressed toggle (Mute, Solo, Loop; 1 px outside its fill); `CanvasText` on the buttons at the edge of a track's panel                                                                                | —                                                                                                                                                 |

The colours that tell the state of a button, a slider or a select are `!important`, so a class of your own that colours a control does not hide its state there. What tells no state, such as a slider's border, stays yours.

The spectrogram keeps its colours, which are the data: its canvases and the frequency labels beside it (`SpectrogramLabels`) are drawn as in the normal theme. Most other parts are elements, and the browser gives them the system colours itself. The sliders and the select draw themselves in system colours (a `GrayText` track and a `CanvasText` thumb; `CanvasText` text, border and arrow). The fades are SVG, whose `fill` Chromium does not force, so the editor colours them itself (the table above). `Playhead` and `PlayheadWithMarker`, passed to `renderPlayhead`, keep their forced-colours rule; a playhead element of your own gets none from the library. To match the editor in parts of your own, `@waveform-playlist/core` exports the media query (`FORCED_COLORS_QUERY`) and the system colour of each part (`FORCED_SYSTEM_COLORS`).

## Best Practices

1. **Contrast** - Ensure sufficient contrast between waveform and background
2. **Selection visibility** - Make selected states clearly distinguishable
3. **Playhead visibility** - Use a high-contrast color for the playhead
4. **Progress visibility** - Consider whether you want both playhead and progress, or just one
5. **Consistency** - Match your application's overall design system
6. **Accessibility** - Test themes with color blindness simulators
7. **Gradients** - Use gradients only for non-scrolling waveforms

## Next Steps

- [Custom Playhead](/docs/react/api/components#custom-playhead) - Create a custom playhead component
- [API Reference: Provider](/docs/react/api/providers/web-audio-provider) - Full provider configuration
- [Examples](/examples) - See themed examples in action
