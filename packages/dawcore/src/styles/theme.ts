import { css, unsafeCSS } from 'lit';
import type { CSSResult } from 'lit';
import {
  CLIP_BOUNDARY_DRAG_LINE_WIDTH,
  CLIP_BOUNDARY_HANDLE_WIDTH,
  CLIP_BOUNDARY_LINE_WIDTH,
  CLIP_BOUNDARY_TOUCH_HANDLE_WIDTH,
  FORCED_COLORS_QUERY,
  edgedFocusRingCss,
  FOCUSED_CLIP_NAME_SHIFT,
  FORCED_FADE_FILL_OPACITY,
  FORCED_SYSTEM_COLORS,
  SELECTED_TRACK_LINE_WIDTH,
  TOUCH_HOLD_ACTION,
} from '@waveform-playlist/core';

/**
 * The default of every theme colour the elements read: one table, so two
 * elements' `var()` fallbacks cannot disagree (#493). Internal: not exported
 * from the package entry.
 *
 * No element declares these properties on itself: each is only read, with
 * its default as the fallback, so a page may set it on the element or on any
 * ancestor (`:root`, a wrapper, `<body>`), and it reaches the elements inside
 * an editor and the control elements placed on the page alike (#1239).
 */
const BASE_DEFAULTS = {
  /** Incandescent amber, bright enough that the trim handle's burnt-orange line is 3:1 against it and against the track background (#818). */
  '--daw-wave-color': '#ffc47a',
  '--daw-playhead-color': '#d08070',
  '--daw-background': '#1a1a2e',
  '--daw-track-background': '#16213e',
  '--daw-ruler-color': '#c49a6c',
  '--daw-ruler-background': '#0f0f1a',
  '--daw-controls-background': '#1a1a2e',
  '--daw-controls-text': '#e0d4c8',
  '--daw-selection-color': 'rgba(99, 199, 95, 0.3)',
  '--daw-clip-header-background': 'rgba(0, 0, 0, 0.4)',
  '--daw-clip-header-text': '#e0d4c8',
} as const;

/** `var(name, default)` for a property of the first group, for the defaults below that build on it. */
const baseVar = (name: keyof typeof BASE_DEFAULTS): string =>
  `var(${name}, ${BASE_DEFAULTS[name]})`;

export const THEME_DEFAULTS = Object.freeze({
  ...BASE_DEFAULTS,
  /** The track controls' quieter text: a slider's word and readout, the remove and grip glyphs at rest. A solid colour, 70 % of the text over the controls background: 6.36:1 on the default palette; on a light background the mix of a text under about 11:1 can fall under 4.5:1, so such a page checks it and sets this property itself. */
  '--daw-controls-text-muted': `color-mix(in srgb, ${baseVar('--daw-controls-text')} 70%, ${baseVar('--daw-controls-background')})`,
  /** Mute, Solo and the move buttons. */
  '--daw-controls-button-background': 'rgba(255, 255, 255, 0.06)',
  '--daw-controls-button-hover-background': 'rgba(255, 255, 255, 0.12)',
  '--daw-controls-button-border': 'rgba(255, 255, 255, 0.1)',
  /** The fill and border of a pressed Mute / Solo. */
  '--daw-controls-mute-color': '#d08070',
  '--daw-controls-solo-color': '#63c75f',
  /** The fill and border of `<daw-record-button>` while a take runs. By default Mute's, whose word colour it shares. */
  '--daw-controls-record-color': 'var(--daw-controls-mute-color, #d08070)',
  /** The word on the fill of a pressed Mute / Solo, and of Record while a take runs. */
  '--daw-controls-pressed-text': '#1a1a2e',
  /** The remove button's glyph under the pointer. */
  '--daw-controls-remove-color': '#d08070',
  /** A slider's track: 3:1 against the controls background and against the thumb (3.30:1 and 3.55:1 on the default palette). */
  '--daw-controls-slider-track': 'rgba(255, 255, 255, 0.36)',
  '--daw-controls-slider-thumb': baseVar('--daw-controls-text'),
  /** The line under each track's row, in the controls column and the timeline. */
  '--daw-track-border': 'rgba(255, 255, 255, 0.05)',
  /**
   * A clip's trim handle under the pointer and while dragged: a line of
   * this colour on the clip's edge, 2 px, 4 px while dragged. Burnt
   * orange, 3:1 or more against what a clip draws on the line's inner side:
   * the bars, the track background around them (a selected row's too), the
   * clip header and the piano roll (#818). The outer side borders the row,
   * the grid or the next clip, and is not held to 3:1.
   */
  '--daw-clip-boundary-color': '#ad6020',
  /** The see-through fill over a clip's faded part, above the fade curve (`fades`). */
  '--daw-fade-overlay-color': 'rgba(200, 100, 80, 0.5)',
  /**
   * The 1 px line along a clip's fade curve (`fades`): by default the trim
   * handle's colour, which is 3:1 against what a clip draws below the
   * curve. The fill alone is under 3:1 against what it covers (#1267).
   */
  '--daw-fade-curve-color': 'var(--daw-clip-boundary-color, #ad6020)',
  /** A MIDI clip's background. */
  '--daw-piano-roll-background': '#1a1a2e',
  /** A MIDI clip's background on the selected track; its notes keep their colour. */
  '--daw-piano-roll-selected-background': '#202832',
  /** The selected track's row in the timeline, and a row being dragged to a new place. */
  '--daw-selected-track-background': 'rgba(99, 199, 95, 0.08)',
  /**
   * The mark of the selected track: a bar at the start of its controls and a
   * line above and below the whole track. By default the trim handle's
   * colour, 3:1 against what the track draws beside it (a stripe of the grid
   * included, which the mark crosses), except a fade or a spectrogram that a
   * line crosses.
   */
  '--daw-selected-track-indicator-color': 'var(--daw-clip-boundary-color, #ad6020)',
  /** The line around the selected clip (`interactive-clips`). By default the selected track's mark. */
  '--daw-selected-clip-indicator-color':
    'var(--daw-selected-track-indicator-color, var(--daw-clip-boundary-color, #ad6020))',
});

/**
 * The defaults of the properties only a canvas reads (in script, not in a
 * stylesheet): the notes of a MIDI clip. Bright, so the trim handle's line is
 * 3:1 against them (#818).
 */
export const CANVAS_THEME_DEFAULTS = Object.freeze({
  '--daw-piano-roll-note-color': '#ffc47a',
});

type ThemeProperty = keyof typeof THEME_DEFAULTS;

/** `var(name, default)` from the table, for a stylesheet. */
export function themeVar(name: ThemeProperty): CSSResult {
  return unsafeCSS(`var(${name}, ${THEME_DEFAULTS[name]})`);
}

/**
 * The hovered and dragged states of both trim handles, in `colour`: a line
 * on the clip's edge, core's `CLIP_BOUNDARY_LINE_WIDTH` wide under the
 * pointer and while pressed (`.pressed`: the timeline captures the pointer
 * on a press, so the handle loses :hover), and `CLIP_BOUNDARY_DRAG_LINE_WIDTH`
 * once a drag has started (`.dragging`, past the drag threshold). The drag
 * rules come last, so a dragged handle keeps the drag width.
 * Nothing is drawn beside it. The colour is 3:1 against the clip's colours on
 * the line's inner side; its outer side borders the row, the grid or the next
 * clip.
 */
function handleStates(colour: CSSResult): CSSResult {
  const hover = unsafeCSS(`${CLIP_BOUNDARY_LINE_WIDTH}px solid`);
  const drag = unsafeCSS(`${CLIP_BOUNDARY_DRAG_LINE_WIDTH}px solid`);
  return css`
    .clip-boundary[data-boundary-edge='left']:hover {
      border-left: ${hover} ${colour};
    }
    .clip-boundary[data-boundary-edge='right']:hover {
      border-right: ${hover} ${colour};
    }
    .clip-boundary[data-boundary-edge='left'].pressed {
      border-left: ${hover} ${colour};
    }
    .clip-boundary[data-boundary-edge='right'].pressed {
      border-right: ${hover} ${colour};
    }
    .clip-boundary[data-boundary-edge='left'].dragging {
      border-left: ${drag} ${colour};
    }
    .clip-boundary[data-boundary-edge='right'].dragging {
      border-right: ${drag} ${colour};
    }
  `;
}

/** The width of the selected clip's line in forced colours, where a thin one is lost. */
const FORCED_CLIP_MARK_WIDTH = SELECTED_TRACK_LINE_WIDTH * 2;
/** Where a clip's focus ring starts: inside the selected clip's mark. */
const ringInset = (markWidth: number) => SELECTED_TRACK_LINE_WIDTH + markWidth;

/** Clip container and header styles for the editor timeline. */
export const clipStyles = css`
  .clip-container {
    position: absolute;
    overflow: hidden;
  }
  /* A clip whose audio or notes are still loading (#848), or whose audio waits for its
     peaks file (#1262): its body is dimmed, its header is not (text dimmed
     with it falls under 4.5:1, #1110). */
  .clip-container .placeholder-body {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    opacity: var(--daw-placeholder-clip-opacity, 0.5);
    background: color-mix(in srgb, ${themeVar('--daw-wave-color')} 35%, transparent);
  }
  /* A clip whose audio failed to load: it stays, like a broken <img>. */
  .clip-container.placeholder.failed {
    background: color-mix(in srgb, var(--daw-clip-failed-color, #e06c75) 15%, transparent);
    outline: 2px dashed var(--daw-clip-failed-color, #e06c75);
    outline-offset: -2px;
  }
  .clip-container.placeholder.failed .placeholder-body {
    opacity: 1;
    background: none;
  }
  .clip-header {
    position: relative;
    z-index: 1;
    /* The editor writes the height (clip-header-height), the line included. */
    box-sizing: border-box;
    background: ${themeVar('--daw-clip-header-background')};
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    display: flex;
    align-items: center;
    /* The clip's focus ring reaches 9 px into it, 10 in forced colours. */
    padding: 0 10px;
    user-select: none;
    -webkit-user-drag: none;
  }
  .clip-header span {
    font-size: 10px;
    font-weight: 500;
    letter-spacing: 0.02em;
    font-family: system-ui, sans-serif;
    color: ${themeVar('--daw-clip-header-text')};
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0.8;
  }
  /* A trim handle draws nothing at rest; under the pointer a line of
     --daw-clip-boundary-color on the clip's edge, wider while dragged, as
     React's ClipBoundary (#818). Above the clip header. */
  .clip-boundary {
    position: absolute;
    top: 0;
    width: ${CLIP_BOUNDARY_HANDLE_WIDTH}px;
    height: 100%;
    box-sizing: border-box;
    z-index: 2;
    cursor: col-resize;
    border: none;
    touch-action: none;
    user-select: none;
    -webkit-user-drag: none;
    transition: border-color 0.1s;
  }
  /* touch-optimized: a finger drags it after a hold, until which it may scroll. */
  .clip-boundary[data-touch-hold] {
    width: ${CLIP_BOUNDARY_TOUCH_HANDLE_WIDTH}px;
    touch-action: ${unsafeCSS(TOUCH_HOLD_ACTION)};
  }
  .clip-boundary[data-boundary-edge='left'] {
    left: 0;
  }
  .clip-boundary[data-boundary-edge='right'] {
    right: 0;
  }
  ${handleStates(themeVar('--daw-clip-boundary-color'))}
  /* Forced colours would paint the line in the text colour: core's system
     colour instead. */
  @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
    .clip-boundary {
      forced-color-adjust: none;
    }
    ${handleStates(unsafeCSS(FORCED_SYSTEM_COLORS.clipBoundary))}
  }
  /* An option of the clip list (#1113): only its header and its trim handles
     take the pointer. A press on its body is the timeline's: it moves the
     playhead or draws a selection, and must not focus the box. */
  .clip-container[data-clip-option] {
    pointer-events: none;
  }
  .clip-container[data-clip-option] > :is(.clip-header[data-interactive], .clip-boundary) {
    pointer-events: auto;
  }
  /* The mark of the selected clip, as React's SelectedClipMark: a line around
     it, inside its box and inside the selected track's lines, which the box
     touches at the top and the bottom. Over the header and the trim handles. */
  .selected-clip-mark {
    position: absolute;
    inset: ${SELECTED_TRACK_LINE_WIDTH}px 0;
    z-index: 3;
    box-sizing: border-box;
    pointer-events: none;
    border: ${SELECTED_TRACK_LINE_WIDTH}px solid ${themeVar('--daw-selected-clip-indicator-color')};
  }
  /* The focus ring, inside that mark, where neither the row's edge nor the
     selected track's lines cut or cover it, over all that the clip draws. */
  .clip-container:focus-visible {
    z-index: 2;
    outline: none;
  }
  .clip-container:focus-visible::after {
    content: '';
    z-index: 4;
    ${unsafeCSS(
      edgedFocusRingCss(
        themeVar('--daw-controls-text').cssText,
        ringInset(SELECTED_TRACK_LINE_WIDTH),
        ringInset(FORCED_CLIP_MARK_WIDTH + 1)
      )
    )}
  }
  /* Off the ring, which would cover the top of its letters. */
  .clip-container:focus-visible .clip-header span {
    transform: translateY(${FOCUSED_CLIP_NAME_SHIFT}px);
  }
  @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
    .selected-clip-mark {
      forced-color-adjust: none;
      border: ${FORCED_CLIP_MARK_WIDTH}px solid ${unsafeCSS(FORCED_SYSTEM_COLORS.selectedTrack)};
    }
  }
  /* A clip's fade drawings (fades, #1267): under the header (z 1) and the
     trim handles (z 2), above the channels. */
  .clip-fade {
    position: absolute;
    display: block;
    overflow: visible;
    pointer-events: none;
  }
  .clip-fade .fade-area {
    fill: ${themeVar('--daw-fade-overlay-color')};
    stroke: none;
  }
  .clip-fade .fade-curve {
    fill: none;
    stroke: ${themeVar('--daw-fade-curve-color')};
    stroke-width: 1px;
    vector-effect: non-scaling-stroke;
  }
  /* Forced colours do not force an SVG fill in Chromium: core's system
     colour, a see-through fill and a solid line, as React's FadeOverlay. */
  @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
    .clip-fade {
      forced-color-adjust: none;
    }
    .clip-fade .fade-area {
      fill: ${unsafeCSS(FORCED_SYSTEM_COLORS.fade)};
      fill-opacity: ${unsafeCSS(FORCED_FADE_FILL_OPACITY)};
    }
    .clip-fade .fade-curve {
      stroke: ${unsafeCSS(FORCED_SYSTEM_COLORS.fade)};
    }
  }
  /* A finger on it moves the clip: without this the browser scrolls. */
  .clip-header[data-interactive] {
    cursor: grab;
    touch-action: none;
  }
  .clip-header[data-interactive][data-touch-hold] {
    touch-action: ${unsafeCSS(TOUCH_HOLD_ACTION)};
  }
  .clip-header[data-interactive]:active {
    cursor: grabbing;
  }
`;
