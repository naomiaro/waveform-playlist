/**
 * Waveform Playlist Theme
 *
 * This file defines the theme interface and default values for the waveform playlist components.
 */

import type { WaveformDrawMode } from '@waveform-playlist/core';

/**
 * Gradient color stop for waveform gradients
 */
export interface GradientStop {
  offset: number; // 0 to 1
  color: string;
}

/**
 * Gradient configuration for waveforms
 * Can be applied vertically (top to bottom) or horizontally (left to right)
 */
export interface WaveformGradient {
  type: 'linear';
  direction: 'vertical' | 'horizontal';
  stops: GradientStop[];
}

/**
 * Waveform color can be a simple string or a gradient configuration
 */
export type WaveformColor = string | WaveformGradient;

/**
 * Type guard to check if a WaveformColor is a gradient
 */
export function isWaveformGradient(color: WaveformColor): color is WaveformGradient {
  return typeof color === 'object' && color !== null && 'type' in color;
}

/**
 * Converts WaveformColor to a CSS background value
 */
export function waveformColorToCss(color: WaveformColor): string {
  if (!isWaveformGradient(color)) {
    return color;
  }

  const direction = color.direction === 'vertical' ? 'to bottom' : 'to right';
  const stops = color.stops.map((stop) => `${stop.color} ${stop.offset * 100}%`).join(', ');

  return `linear-gradient(${direction}, ${stops})`;
}

export interface WaveformTheme {
  /**
   * Waveform drawing mode (`WaveformDrawMode`, from `@waveform-playlist/core`)
   * determines how colors are applied:
   * - 'inverted': Canvas draws waveOutlineColor in areas WITHOUT audio (current default).
   *               waveFillColor shows through where audio peaks are. Good for gradient bars.
   * - 'normal': Canvas draws waveFillColor bars where audio peaks ARE.
   *             waveOutlineColor is used as background. Good for gradient backgrounds.
   */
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
  /**
   * The mark of the selected track: a bar at the start of its controls and a
   * line above and below the whole track. Default: `defaultTheme`'s dark blue.
   * Keep it 3:1 against `selectedTrackControlsBackground`,
   * `selectedTrackBackground`, `selectedWaveOutlineColor`,
   * `selectedWaveFillColor`, `selectedClipHeaderBackgroundColor` and
   * `pianoRollSelectedBackgroundColor`: it is drawn over them.
   * `transparent` turns the mark off, except in forced colours.
   */
  selectedTrackIndicatorColor?: string;
  /**
   * The mark of the selected clip, a line around it. Default:
   * `selectedTrackIndicatorColor`; the same pairs hold. `transparent` turns the
   * mark off, except in forced colours.
   */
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
  /** Text, and the focus ring of a control: at least 4.5:1 against the page, the track controls and the other backgrounds here. */
  textColor: string;
  textColorMuted: string;

  // Interactive element colors
  inputBackground: string;
  inputBorder: string;
  inputText: string;
  inputPlaceholder: string;
  /**
   * The border of a focused text input or select, and the checkboxes' `accent-color`.
   * The focus ring of a control is in `textColor`.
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
  /** A slider's track: 3:1 or more against the track controls (`surfaceColor`, `selectedTrackControlsBackground`) and `inputBackground`. */
  sliderTrackColor: string;
  /** A slider's thumb, ringed with `inputBackground`: 3:1 or more against that ring. */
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
   * The active row of the annotation list (its edge, tint and glow) and the
   * list's focus rings. Optional, so a complete theme object written before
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
  /**
   * The background of a MIDI clip on the selected track, and of the row beside
   * it. Default: `defaultTheme`'s light blue. Keep `pianoRollNoteColor` 3:1
   * against it, as against `pianoRollBackgroundColor`: the notes keep their
   * colour when the track is selected.
   */
  pianoRollSelectedBackgroundColor?: string;

  /**
   * Background behind a spectrogram. Optional so that a complete theme
   * object written before the key existed still type-checks; without it the
   * colour is `#000`.
   */
  spectrogramBackgroundColor?: string;

  /**
   * Opacity (0 to 1) of the body of a clip whose audio or notes are still loading
   * (`Clip` with `isPlaceholder`); its header keeps full opacity. Optional so
   * that a complete theme object written before the key existed still
   * type-checks; without it, or with a value that is not a number from 0 to
   * 1, the opacity is 0.5.
   */
  placeholderClipOpacity?: number;

  // Spacing and sizing
  borderRadius: string;
  fontFamily: string;
  fontSize: string;
  fontSizeSmall: string;
}

export const defaultTheme: WaveformTheme = {
  waveformDrawMode: 'inverted',
  waveOutlineColor: '#ffffff', // Inverted mode: white around the waveform
  waveFillColor: '#1a7f8e', // Teal waveform (shows through where the peaks are)
  waveProgressColor: 'rgba(0, 0, 0, 0.10)', // Subtle dark overlay for light mode

  selectedWaveOutlineColor: '#ffffff',
  selectedWaveFillColor: '#00a1c1', // Selected: brighter cyan, 3:1 on the white outline
  selectedTrackControlsBackground: '#d9e9ff', // Light blue background for selected track controls
  selectedTrackBackground: '#e8f0fe', // Light blue tint for selected track waveform area
  // 3:1 against the selected track's controls, row, waveform and piano roll
  selectedTrackIndicatorColor: '#00357a',
  gridMajorLineColor: 'rgba(0, 0, 0, 0.14)',
  gridMinorLineColor: 'rgba(0, 0, 0, 0.07)',
  gridHighlightColor: 'rgba(0, 0, 0, 0.03)',
  gridSelectedTrackBackground: 'rgba(0, 112, 224, 0.08)',
  timeColor: '#000',
  timescaleBackgroundColor: '#fff',
  playheadColor: '#f00',
  selectionColor: 'rgba(255, 105, 180, 0.7)', // hot pink - high contrast on light backgrounds
  loopRegionColor: 'rgba(59, 130, 246, 0.3)', // Blue - distinct from pink selection
  loopMarkerColor: '#3b82f6', // Blue marker triangles
  clipHeaderBackgroundColor: 'rgba(0, 0, 0, 0.1)',
  clipHeaderBorderColor: 'rgba(0, 0, 0, 0.2)',
  clipHeaderTextColor: '#333',
  clipHeaderFontFamily: 'inherit',
  selectedClipHeaderBackgroundColor: '#b3d9ff', // Brighter blue for selected track clip headers

  // Fade overlay colors
  fadeOverlayColor: 'rgba(0, 0, 0, 0.4)', // Semi-transparent overlay for fade regions

  // Trim handle line: 21:1 on the outline; 3.14:1 or more on everything else
  // a clip draws (the played fill 3.76, a note 3.14, the fill
  // 4.47, the headers 14.29 or more)
  clipBoundaryColor: '#000000',

  // UI component colors
  backgroundColor: '#ffffff',
  surfaceColor: '#f5f5f5',
  borderColor: '#ddd',
  textColor: '#333',
  textColorMuted: '#666',

  // Interactive element colors
  inputBackground: '#ffffff',
  inputBorder: '#ccc',
  inputText: '#333',
  inputPlaceholder: '#767676', // 4.5:1 on inputBackground
  inputFocusBorder: '#0066cc',

  // Button colors - blue to match common UI patterns; white text is 4.8:1 on
  // the background and 6.6:1 on the hover
  buttonBackground: '#0070e0',
  buttonText: '#ffffff',
  buttonBorder: '#005bb5',
  buttonHoverBackground: '#005bb5',

  // Pressed Mute and Solo: white text 4.5:1 on each fill, the fills 3.6:1 or
  // more against the track controls' backgrounds
  muteButtonColor: '#dc3545',
  soloButtonColor: '#128293',
  pressedButtonTextColor: '#ffffff',
  removeButtonHoverColor: '#dc3545',

  // Slider colors
  sliderTrackColor: '#767676',
  // Dark goldenrod, ringed with inputBackground: 4.95:1 against the ring.
  // The track is 3:1 against the controls, selected or not, and the ring.
  sliderThumbColor: '#946800',

  // Annotation colors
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

  // Piano roll colors: dark notes on a light background, so the trim handle
  // line is 3:1 against the background and the notes. The notes keep one colour,
  // 6.1:1 against the background and 4.8:1 against the selected one
  pianoRollNoteColor: '#276565',
  pianoRollBackgroundColor: '#f4f4f8',
  pianoRollSelectedBackgroundColor: '#c2dcff',
  spectrogramBackgroundColor: '#000',

  // Spacing and sizing
  borderRadius: '4px',
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, sans-serif',
  fontSize: '14px',
  fontSizeSmall: '12px',
};

export const darkTheme: WaveformTheme = {
  // Inverted mode: waveOutlineColor = background, waveFillColor = bars
  waveformDrawMode: 'inverted',
  // Black bars in the glow of an incandescent bulb, far enough apart that the
  // trim handle's burnt-orange line (clipBoundaryColor) is 3:1 against both
  waveOutlineColor: '#ffb15e', // Tungsten amber for background
  waveFillColor: '#000000', // Black bars
  waveProgressColor: 'rgba(100, 70, 40, 0.4)', // Warm brown progress overlay
  // Selected: the same bars in a brighter glow
  selectedWaveFillColor: '#000000',
  selectedWaveOutlineColor: '#ffdca8', // Brighter amber background when selected
  selectedTrackControlsBackground: '#2a2218', // Dark warm brown for selected track controls
  selectedTrackBackground: '#ffdca8', // Selected track waveform area (matches selected clip)
  // 3:1 against the selected track's controls, row, waveform and piano roll
  selectedTrackIndicatorColor: '#c4530f',
  gridMajorLineColor: 'rgba(0, 0, 0, 0.24)',
  gridMinorLineColor: 'rgba(0, 0, 0, 0.12)',
  gridHighlightColor: 'rgba(0, 0, 0, 0.05)',
  gridSelectedTrackBackground: 'rgba(255, 255, 255, 0.40)',
  timeColor: '#d8c0a8', // Warm amber for timescale text
  timescaleBackgroundColor: '#1a1612', // Dark warm brown background
  playheadColor: '#3a8838', // Darker Ampelmännchen green playhead
  selectionColor: 'rgba(60, 140, 58, 0.6)', // Darker Ampelmännchen green selection - visible on dark backgrounds
  loopRegionColor: 'rgba(96, 165, 250, 0.35)', // Light blue - distinct from green selection
  loopMarkerColor: '#60a5fa', // Light blue marker triangles
  clipHeaderBackgroundColor: '#14100c', // Dark background for clip headers
  clipHeaderBorderColor: 'rgba(200, 160, 120, 0.25)',
  clipHeaderTextColor: '#d8c0a8', // Warm amber text
  clipHeaderFontFamily: 'inherit',
  selectedClipHeaderBackgroundColor: '#24180e', // Darker warm brown for selected clip headers

  // Fade overlay colors
  fadeOverlayColor: 'rgba(200, 100, 80, 0.5)', // Warm red-orange overlay visible on dark backgrounds

  // Trim handle line, burnt orange: 3.0:1 or more on the amber, the bars
  // (played or not), the headers and the piano roll
  clipBoundaryColor: '#b44709',

  // UI component colors
  backgroundColor: '#1e1e1e',
  surfaceColor: '#2d2d2d',
  borderColor: '#444',
  textColor: '#e0e0e0',
  textColorMuted: '#999',

  // Interactive element colors
  inputBackground: '#2d2d2d',
  inputBorder: '#555',
  inputText: '#e0e0e0',
  inputPlaceholder: '#999', // 4.5:1 on inputBackground
  inputFocusBorder: '#4A9EFF',

  // Button colors - Ampelmännchen green (#63C75F) with black text
  buttonBackground: '#63C75F',
  buttonText: '#0a0a0f',
  buttonBorder: '#52b84e',
  buttonHoverBackground: '#78d074',

  // Pressed Mute and Solo, as <daw-editor>'s: dark text 6.5:1 or more on
  // each fill, the fills 4.5:1 or more against the track controls' backgrounds
  muteButtonColor: '#d08070',
  soloButtonColor: '#63c75f',
  pressedButtonTextColor: '#0a0a0f',
  removeButtonHoverColor: '#d08070',

  // Slider colors
  sliderTrackColor: '#808080',
  sliderThumbColor: '#f0c040', // brighter goldenrod for dark mode

  // Annotation colors (dark mode - warm amber theme)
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

  // Piano roll colors
  pianoRollNoteColor: '#ffb15e',
  pianoRollBackgroundColor: '#0d0d14',
  pianoRollSelectedBackgroundColor: '#2b1a08', // Dark amber: the trim handle line keeps 3:1
  spectrogramBackgroundColor: '#000',

  // Spacing and sizing
  borderRadius: '4px',
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, sans-serif',
  fontSize: '14px',
  fontSizeSmall: '12px',
};
