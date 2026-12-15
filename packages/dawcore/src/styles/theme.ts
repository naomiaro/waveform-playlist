import { css, unsafeCSS } from 'lit';
import type { CSSResult } from 'lit';

/**
 * The default of every theme colour the elements read: one table, so the
 * editor's own value and each element's `var()` fallback cannot disagree
 * (#493). Internal: not exported from the package entry.
 *
 * The first group ({@link HOST_THEME_PROPERTIES}) is also declared on
 * `<daw-editor>`'s `:host`, so inside an editor those win over a value an
 * ancestor of the editor sets: set them on `<daw-editor>` itself. The rest
 * are only read with a fallback, so they may be set on the editor or on any
 * ancestor, and they reach the control elements placed on the page too.
 */
const BASE_DEFAULTS = {
  '--daw-wave-color': '#c49a6c',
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

/** `var(name, default)` for a property of the base group. */
const baseVar = (name: keyof typeof BASE_DEFAULTS): string => `var(${name}, ${BASE_DEFAULTS[name]})`;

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
  /** The word on a pressed Mute / Solo fill. */
  '--daw-controls-pressed-text': '#1a1a2e',
  /** The remove button's glyph under the pointer. */
  '--daw-controls-remove-color': '#d08070',
  '--daw-controls-slider-track': 'rgba(255, 255, 255, 0.12)',
  '--daw-controls-slider-thumb': baseVar('--daw-controls-text'),
  /** The line under each track's row, in the controls column and the timeline. */
  '--daw-track-border': 'rgba(255, 255, 255, 0.05)',
});

type ThemeProperty = keyof typeof THEME_DEFAULTS;

/** The properties `<daw-editor>` declares on its `:host`. */
export const HOST_THEME_PROPERTIES = Object.freeze(
  Object.keys(BASE_DEFAULTS) as (keyof typeof BASE_DEFAULTS)[]
);

/** `var(name, default)` from the table, for a stylesheet. */
export function themeVar(name: ThemeProperty): CSSResult {
  return unsafeCSS(`var(${name}, ${THEME_DEFAULTS[name]})`);
}

/** The editor's own values of the base group (see {@link THEME_DEFAULTS}). */
export const hostStyles = unsafeCSS(
  `:host {\n${HOST_THEME_PROPERTIES.map((name) => `    ${name}: ${THEME_DEFAULTS[name]};`).join('\n')}\n  }`
);

/** Clip container and header styles for the editor timeline. */
export const clipStyles = css`
  .clip-container {
    position: absolute;
    overflow: hidden;
  }
  /* A clip whose audio is still loading (#848): its body is dimmed, its
     header is not (text dimmed with it falls under 4.5:1, #1110). */
  .clip-container.placeholder .placeholder-body {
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
    height: 20px;
    background: ${themeVar('--daw-clip-header-background')};
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    display: flex;
    align-items: center;
    padding: 0 6px;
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
  .clip-boundary {
    position: absolute;
    top: 0;
    width: 8px;
    height: 100%;
    z-index: 2;
    cursor: col-resize;
    background: transparent;
    border: none;
    touch-action: none;
    user-select: none;
    -webkit-user-drag: none;
    transition: background 0.1s, border-color 0.1s;
  }
  .clip-boundary[data-boundary-edge='left'] {
    left: 0;
  }
  .clip-boundary[data-boundary-edge='right'] {
    right: 0;
  }
  .clip-boundary[data-boundary-edge='left']:hover {
    background: rgba(255, 255, 255, 0.2);
    border-left: 2px solid rgba(255, 255, 255, 0.5);
  }
  .clip-boundary[data-boundary-edge='right']:hover {
    background: rgba(255, 255, 255, 0.2);
    border-right: 2px solid rgba(255, 255, 255, 0.5);
  }
  .clip-boundary[data-boundary-edge='left'].dragging {
    background: rgba(255, 255, 255, 0.4);
    border-left: 2px solid rgba(255, 255, 255, 0.8);
  }
  .clip-boundary[data-boundary-edge='right'].dragging {
    background: rgba(255, 255, 255, 0.4);
    border-right: 2px solid rgba(255, 255, 255, 0.8);
  }
  .clip-header[data-interactive] {
    cursor: grab;
  }
  .clip-header[data-interactive]:active {
    cursor: grabbing;
  }
`;
