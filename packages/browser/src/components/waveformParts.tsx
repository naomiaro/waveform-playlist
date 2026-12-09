/**
 * The parts of the view (#685), exported from the package: a consumer
 * composes them inside `WaveformRoot` (or, the ones its provider can serve,
 * inside `MediaElementWaveformRoot`). `Waveform`, `WaveformEditor` and
 * `MediaElementWaveform` are ready-made compositions of them.
 *
 * A part reads what it draws from the provider's contexts and from the root's
 * two layout values (waveformLayoutContext.ts); its props are the options of
 * that part alone. The root sorts its children into the three places a
 * playlist has (the timescale strip, the controls column, the scrolling
 * tracks area) by part type, see `sortWaveformParts`.
 *
 * A part is the component that draws, not a wrapper that forwards to one:
 * the tracks part is in TrackRows.tsx, the controls in
 * TrackControlsColumn.tsx, the overlays in VisualizationOverlays.tsx. The
 * parts with no children are memoized, except the playhead: the component
 * that composes them usually re-renders with the tracks (it holds them), and
 * a part whose props did not change should not follow.
 */
import React, { use, type ReactNode } from 'react';
import { SmartScale } from '@waveform-playlist/ui-components';
import {
  DEFAULT_TIMESCALE_HEIGHT,
  MAX_PIXELS,
  drawnPixels,
  shownValue,
} from '@waveform-playlist/core';
import {
  WaveformTracks,
  scanTracksParts,
  type TracksMarkers,
  type WaveformTracksProps,
} from './TrackRows';
import {
  DEFAULT_TRACK_CONTROLS_WIDTH,
  WaveformTrackControls,
  type WaveformTrackControlsProps,
} from './TrackControlsColumn';
import { WaveformLoopRegion } from './VisualizationOverlays';
import { useWaveformExtent, WaveformPartPlaceContext } from './waveformLayoutContext';
import { warnMisplacedPart } from './partWarnings';
import { WaveformViewOptions } from './WaveformViewOptions';

export {
  WaveformTracks,
  WaveformClipHeaders,
  WaveformFades,
  WaveformGrid,
  WaveformRecordingPreview,
  scanTracksParts,
} from './TrackRows';
export { WaveformTrackControls } from './TrackControlsColumn';

export interface WaveformTimescaleProps {
  /**
   * Custom tick label. `label` is already formatted for the scale mode. The
   * output is decorative: it is inside the timescale's `aria-hidden` wrapper,
   * hidden from assistive technology, so it must not be focusable or
   * interactive (no buttons, links or `tabIndex`).
   */
  renderTick?: (label: string, pixelPosition: number) => ReactNode;
  /**
   * Width of one label character in pixels, which spaces the labels so they do
   * not overlap. Set it when `renderTick` draws labels in another size than the
   * default ones. Default: 0.625 × the default labels' font size (0.75rem) at
   * the page's root font size.
   */
  labelCharWidth?: number;
  /**
   * Height in pixels of the timescale strip. The root reads it from the
   * element, as it reads the width of the controls part: the strip is the
   * root's own, above the scrolling area. Cut to whole pixels; one that is
   * then not from 1 to core's `MAX_PIXELS` draws the default, with a
   * development warning. Default: 30 (core's `DEFAULT_TIMESCALE_HEIGHT`)
   */
  height?: number;
}

/** The time ruler, as long as the root's timeline. */
export const WaveformTimescale = React.memo(function WaveformTimescale({
  renderTick,
  labelCharWidth,
}: WaveformTimescaleProps) {
  // `height` is read by the root (`sortWaveformParts`), which draws the strip.
  const { displayDuration } = useWaveformExtent('The timescale');
  if (use(WaveformPartPlaceContext) !== 'timescale') {
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnMisplacedPart(
          '<WaveformTimescale> is drawn among the tracks, not in the timescale strip: the root ' +
            'recognises a part by its element type, so it must be a child of the root (a fragment ' +
            'is fine), not wrapped in another component.'
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
  }
  return (
    <SmartScale
      durationMs={displayDuration * 1000}
      renderTick={renderTick}
      labelCharWidth={labelCharWidth}
    />
  );
});

export { WaveformLoopRegion, WaveformPlayhead, WaveformSelection } from './VisualizationOverlays';

export interface SortedWaveformParts {
  /** Drawn in the timescale strip, in order. */
  timescale: ReactNode[];
  /** Drawn in the controls column, in order. */
  controls: ReactNode[];
  /**
   * Drawn in the scrolling tracks area, in order: one entry per child, `null`
   * for a child that is drawn elsewhere or not at all.
   */
  content: ReactNode[];
  /** The per-clip parts of the tracks part (all off when there is none). */
  tracksOptions: TracksMarkers;
  /** Width of the controls column in pixels, from the controls part; 0 without one. */
  controlsWidth: number;
  /** Height of the timescale strip in pixels, from the timescale part; 0 without a strip. */
  timescaleHeight: number;
}

const TIMESCALE_PARTS: ReadonlySet<unknown> = new Set([WaveformTimescale, WaveformLoopRegion]);
const CONTROLS_PARTS: ReadonlySet<unknown> = new Set([WaveformTrackControls]);

/**
 * Sorts the root's children into the places a playlist has. Fragments are
 * looked through; anything that is not a known part (the consumer's own
 * element, or a part wrapped in another component) goes to the tracks area.
 *
 * The elements are returned as they were given (no clone, no new key), so a
 * render of the root that received the same children hands React the same
 * elements and the parts are skipped. Call it from a `useMemo` on `children`.
 * The elements have no keys of their own: render the tracks-area and controls
 * lists as the children of one element (spread, not an array), and give the
 * strip's parts a key by kind (`useWaveformParts` does both).
 */
export function sortWaveformParts(children: ReactNode): SortedWaveformParts {
  const sorted: SortedWaveformParts = {
    timescale: [],
    controls: [],
    content: [],
    tracksOptions: {
      showClipHeaders: false,
      showFades: false,
      showGrid: false,
      recordingState: undefined,
    },
    controlsWidth: 0,
    timescaleHeight: 0,
  };
  let timescaleHeightGiven = false;
  let tracksParts = 0;
  const visit = (node: ReactNode) => {
    React.Children.forEach(node, (child) => {
      if (React.isValidElement(child)) {
        if (child.type === React.Fragment) {
          visit((child.props as { children?: ReactNode }).children);
          return;
        }
        if (TIMESCALE_PARTS.has(child.type)) {
          // The first timescale part says how tall the strip is; a strip that
          // holds only a loop region is the default height.
          if (child.type === WaveformTimescale && !timescaleHeightGiven) {
            timescaleHeightGiven = true;
            const { height } = child.props as WaveformTimescaleProps;
            // `null` (plain JavaScript) means "not given", like `undefined`.
            const given = height !== undefined && height !== null;
            const pixels = given ? drawnPixels(height) : null;
            if (given && pixels === null) {
              try {
                if (process.env.NODE_ENV !== 'production') {
                  warnMisplacedPart(
                    '<WaveformTimescale height> must be whole pixels from 1 to ' +
                      MAX_PIXELS +
                      ': ' +
                      shownValue(height) +
                      ' is replaced by ' +
                      DEFAULT_TIMESCALE_HEIGHT +
                      '. Leave the part out to have no timescale.'
                  );
                }
              } catch {
                // No `process` (no bundler): a production page.
              }
            }
            sorted.timescaleHeight = pixels ?? DEFAULT_TIMESCALE_HEIGHT;
          } else if (sorted.timescaleHeight === 0) {
            sorted.timescaleHeight = DEFAULT_TIMESCALE_HEIGHT;
          }
          sorted.timescale.push(child);
          sorted.content.push(null);
          return;
        }
        if (CONTROLS_PARTS.has(child.type)) {
          // The first controls part says how wide the column is.
          if (sorted.controls.length === 0) {
            const { width } = child.props as WaveformTrackControlsProps;
            // `null` (plain JavaScript) means "not given", like `undefined`.
            const given = width !== undefined && width !== null;
            if (given && !(width > 0)) {
              try {
                if (process.env.NODE_ENV !== 'production') {
                  warnMisplacedPart(
                    '<WaveformTrackControls width> must be a positive number of pixels: with ' +
                      shownValue(width) +
                      ' no controls column is drawn. Leave the part out to have none.'
                  );
                }
              } catch {
                // No `process` (no bundler): a production page.
              }
            }
            // Not a positive number: no column, and 0 for whoever reads the width.
            sorted.controlsWidth = !given ? DEFAULT_TRACK_CONTROLS_WIDTH : width > 0 ? width : 0;
          }
          sorted.controls.push(child);
          sorted.content.push(null);
          return;
        }
        if (child.type === WaveformViewOptions) {
          // A root reads the options above itself: these do nothing for it,
          // and the parts inside them are wrapped, so not recognised either.
          try {
            if (process.env.NODE_ENV !== 'production') {
              warnMisplacedPart(
                '<WaveformViewOptions> inside a waveform root does nothing for that root: a root ' +
                  'reads the options above it. Put <WaveformViewOptions> around the root.'
              );
            }
          } catch {
            // No `process` (no bundler): a production page.
          }
        }
        if (child.type === WaveformTracks) {
          tracksParts++;
          sorted.tracksOptions = scanTracksParts((child.props as WaveformTracksProps).children);
        }
      }
      // Every child keeps one position in the tracks area, also one that is
      // drawn elsewhere or not at all (`{flag && <Part />}`): the parts after
      // it are then not remounted when it comes or goes.
      // (`Children.forEach` already hands over `null` for `false` and `undefined`.)
      sorted.content.push(child);
    });
  };
  visit(children);
  if (sorted.controls.length > 1) {
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnMisplacedPart(
          'A waveform root has more than one <WaveformTrackControls>: each draws a panel for every ' +
            'track in the one controls column, which is as wide as the first says.'
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
  }
  if (tracksParts > 1) {
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnMisplacedPart(
          'A waveform root has more than one <WaveformTracks>: each draws every row, and the row ' +
            'heights follow the per-clip parts of the last one.'
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
  }
  return sorted;
}
