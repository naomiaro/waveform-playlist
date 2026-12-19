/**
 * The options that only affect how a view draws (#689): row height, bar
 * style, playhead width, and the word drawn for a track with no name. One
 * home for them, read by the root of each view below.
 *
 * It is a context and not props of a root or a part because several
 * components draw with these values (the root lays the rows out, the channels
 * draw the bars, the playhead takes its width) and because one set of options
 * often serves several views: ten players on a page, each under its own
 * provider, are styled by one `<WaveformViewOptions>` above them all.
 */
import React, { createContext, use, useMemo, type ReactNode } from 'react';
import {
  DEFAULT_BAR_GAP,
  DEFAULT_BAR_WIDTH,
  DEFAULT_EMPTY_TRACKS_HEIGHT,
  DEFAULT_PLAYHEAD_WIDTH,
  DEFAULT_TIMELINE_LABEL,
  DEFAULT_TRACK_CONTROL_TEXT,
  DEFAULT_WAVE_HEIGHT,
  BAR_GAP_RULE,
  BAR_WIDTH_RULE,
  MAX_PIXELS,
  POSITIVE_RULE,
  WHOLE_PIXELS_OR_ZERO_RULE,
  drawnPixels,
  numberUnder,
  readableText,
  shownValue,
  timelineLabel as shownTimelineLabel,
} from '@waveform-playlist/core';
import { warnOnce } from './partWarnings';

export interface WaveformViewOptionsValue {
  /** Height in pixels of one channel of a track. Default: 100 */
  waveHeight?: number;
  /** Width in pixels of a waveform bar. Default: 1 */
  barWidth?: number;
  /** Space in pixels between two bars. Default: 0 */
  barGap?: number;
  /** Draw bars with rounded caps (radius `barWidth / 2`). Default: false */
  roundedBars?: boolean;
  /** Width in pixels of the playhead line. Default: 1, whatever `barWidth` and `barGap` are */
  progressBarWidth?: number;
  /**
   * The word shown and spoken for a track whose name is empty or only
   * whitespace: in its track controls (`Mute, Untitled`) and in the header
   * of a clip that has no name of its own. Default: `Untitled`. An empty or
   * blank word keeps the default.
   */
  untitledTrack?: string;
  /**
   * Height in pixels of the tracks area while there is no track, with or
   * without `<WaveformGrid />`. 0 draws no area. Default: 200
   */
  emptyTracksHeight?: number;
  /**
   * The spoken name of the view's scroll area, a `role="region"` that is a
   * Tab stop while it has something to scroll (#1122). Default: `Timeline`
   * (core's `DEFAULT_TIMELINE_LABEL`). An empty or blank text keeps the
   * default. A region is a landmark: give each view on a page its own name,
   * with a `<WaveformViewOptions>` around each root.
   */
  timelineLabel?: string;
}

export interface WaveformViewOptionsProps extends WaveformViewOptionsValue {
  children?: ReactNode;
}

const NO_OPTIONS: WaveformViewOptionsValue = {};

/** INTERNAL: what the nearest `<WaveformViewOptions>` says, inherited props included. */
const WaveformViewOptionsContext = createContext<WaveformViewOptionsValue>(NO_OPTIONS);

/**
 * Sets view options for every waveform root below it, under either provider.
 * It may sit above the provider, and above several.
 *
 * A prop that is left out is taken from the `<WaveformViewOptions>` above
 * (`??`, so `0` and `false` are values), and from the defaults when there is
 * none: nest one to change a single option for part of the tree. A nested one
 * cannot return an option to its default: write the value.
 *
 * It goes ABOVE a root. A root reads the options above itself, so one written
 * among a root's children does nothing for that root (and warns).
 */
export const WaveformViewOptions: React.FC<WaveformViewOptionsProps> = ({
  children,
  waveHeight: ownWaveHeight,
  barWidth: ownBarWidth,
  barGap: ownBarGap,
  roundedBars: ownRoundedBars,
  progressBarWidth: ownProgressBarWidth,
  untitledTrack: ownUntitledTrack,
  emptyTracksHeight: ownEmptyTracksHeight,
  timelineLabel: ownTimelineLabel,
}) => {
  const above = use(WaveformViewOptionsContext);
  const waveHeight = ownWaveHeight ?? above.waveHeight;
  const barWidth = ownBarWidth ?? above.barWidth;
  const barGap = ownBarGap ?? above.barGap;
  const roundedBars = ownRoundedBars ?? above.roundedBars;
  const progressBarWidth = ownProgressBarWidth ?? above.progressBarWidth;
  const untitledTrack = ownUntitledTrack ?? above.untitledTrack;
  const emptyTracksHeight = ownEmptyTracksHeight ?? above.emptyTracksHeight;
  const timelineLabel = ownTimelineLabel ?? above.timelineLabel;
  // Memoized on the eight values: the component that renders this usually
  // holds the tracks and renders whenever they change.
  const value = useMemo<WaveformViewOptionsValue>(
    () => ({
      waveHeight,
      barWidth,
      barGap,
      roundedBars,
      progressBarWidth,
      untitledTrack,
      emptyTracksHeight,
      timelineLabel,
    }),
    [
      waveHeight,
      barWidth,
      barGap,
      roundedBars,
      progressBarWidth,
      untitledTrack,
      emptyTracksHeight,
      timelineLabel,
    ]
  );
  return <WaveformViewOptionsContext value={value}>{children}</WaveformViewOptionsContext>;
};

/** INTERNAL: every option with a value, as a root draws with them. */
export interface ResolvedViewOptions {
  waveHeight: number;
  barWidth: number;
  barGap: number;
  roundedBars: boolean;
  progressBarWidth: number;
  untitledTrack: string;
  emptyTracksHeight: number;
  timelineLabel: string;
}

/**
 * INTERNAL: the options a root draws with. Called by the two roots only; what
 * is drawn below a root reads the resolved values from ui-components'
 * `WaveformViewInfoContext`, where the root publishes them once (memoized there),
 * and the untitled word and the empty tracks height from the browser contexts
 * of waveformLayoutContext.ts.
 *
 * The rules and defaults are core's, the ones `<daw-editor>` draws with
 * (`drawnPixels`, `BAR_WIDTH_RULE`, `BAR_GAP_RULE`, `POSITIVE_RULE`), and a
 * string is read by HTML's rules as `<daw-editor>` reads its attributes
 * (`"40px"` is 40; core's `numberUnder`). A value that cannot be
 * drawn is replaced by its default, with one development warning per
 * message: a row height is cut to whole pixels and must then be from 1 to
 * `MAX_PIXELS`; a bar width must be a finite number above 0; a gap a finite
 * number of 0 or more; a playhead width that is not a finite number above 0
 * becomes the default, 1 (core's `DEFAULT_PLAYHEAD_WIDTH`); the empty tracks height is read
 * as a row height is, except that 0 is accepted. An untitled word that is not a
 * string is replaced by the default with a warning, and an empty or blank one
 * without (core's `readableText`); `null` is not given. `<daw-editor>`'s
 * `trackControlStrings.untitledTrack` resolves the same way. The timeline
 * label is read as the untitled word is, with `Timeline` as its default
 * (core's `timelineLabel`, which `<daw-editor timeline-label>` uses too).
 */
export function useResolvedViewOptions(): ResolvedViewOptions {
  const options = use(WaveformViewOptionsContext);
  const givenWaveHeight = options.waveHeight ?? DEFAULT_WAVE_HEIGHT;
  const givenBarWidth = options.barWidth ?? DEFAULT_BAR_WIDTH;
  const givenBarGap = options.barGap ?? DEFAULT_BAR_GAP;
  const roundedBars = options.roundedBars ?? false;

  let waveHeight = drawnPixels(givenWaveHeight);
  if (waveHeight === null) {
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnOnce(
          `<WaveformViewOptions waveHeight> must be whole pixels from 1 to ${MAX_PIXELS}: ${shownValue(givenWaveHeight)} ` +
            `is replaced by ${DEFAULT_WAVE_HEIGHT}.`
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
    waveHeight = DEFAULT_WAVE_HEIGHT;
  }
  let barWidth = numberUnder(givenBarWidth, BAR_WIDTH_RULE);
  if (barWidth === null) {
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnOnce(
          `<WaveformViewOptions barWidth> must be a finite number of pixels above 0: ${shownValue(givenBarWidth)} ` +
            `is replaced by ${DEFAULT_BAR_WIDTH}.`
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
    barWidth = DEFAULT_BAR_WIDTH;
  }
  let barGap = numberUnder(givenBarGap, BAR_GAP_RULE);
  if (barGap === null) {
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnOnce(
          `<WaveformViewOptions barGap> must be a finite number of pixels, 0 or more: ${shownValue(givenBarGap)} ` +
            `is replaced by ${DEFAULT_BAR_GAP}.`
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
    barGap = DEFAULT_BAR_GAP;
  }
  // Core's default, as <daw-playhead> draws it; it does not follow the bars.
  const givenProgressBarWidth = options.progressBarWidth;
  let progressBarWidth =
    givenProgressBarWidth == null
      ? DEFAULT_PLAYHEAD_WIDTH
      : numberUnder(givenProgressBarWidth, POSITIVE_RULE);
  if (progressBarWidth === null) {
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnOnce(
          `<WaveformViewOptions progressBarWidth> must be a finite number of pixels above 0: ` +
            `${shownValue(givenProgressBarWidth)} is replaced by ${DEFAULT_PLAYHEAD_WIDTH}. ` +
            'Leave <WaveformPlayhead> out to draw no playhead.'
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
    progressBarWidth = DEFAULT_PLAYHEAD_WIDTH;
  }

  const givenUntitled: unknown = options.untitledTrack;
  if (givenUntitled != null && typeof givenUntitled !== 'string') {
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnOnce(
          `<WaveformViewOptions untitledTrack> must be a string: ${shownValue(givenUntitled)} ` +
            `is replaced by ${DEFAULT_TRACK_CONTROL_TEXT.untitledTrack}.`
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
  }
  const untitledTrack =
    (typeof givenUntitled === 'string' ? readableText(givenUntitled) : undefined) ??
    DEFAULT_TRACK_CONTROL_TEXT.untitledTrack;

  const givenTimelineLabel: unknown = options.timelineLabel;
  if (givenTimelineLabel != null && typeof givenTimelineLabel !== 'string') {
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnOnce(
          `<WaveformViewOptions timelineLabel> must be a string: ${shownValue(givenTimelineLabel)} ` +
            `is replaced by ${DEFAULT_TIMELINE_LABEL}.`
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
  }
  const timelineLabel = shownTimelineLabel(givenTimelineLabel);

  const givenEmptyTracksHeight = options.emptyTracksHeight ?? DEFAULT_EMPTY_TRACKS_HEIGHT;
  let emptyTracksHeight = numberUnder(givenEmptyTracksHeight, WHOLE_PIXELS_OR_ZERO_RULE);
  if (emptyTracksHeight === null) {
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnOnce(
          `<WaveformViewOptions emptyTracksHeight> must be whole pixels from 0 to ${MAX_PIXELS}: ` +
            `${shownValue(givenEmptyTracksHeight)} is replaced by ${DEFAULT_EMPTY_TRACKS_HEIGHT}.`
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
    emptyTracksHeight = DEFAULT_EMPTY_TRACKS_HEIGHT;
  }

  // A new object on every call: the roots read its fields, and the frame
  // memoizes what it publishes on those values, so nothing follows its identity.
  return {
    waveHeight,
    barWidth,
    barGap,
    roundedBars,
    progressBarWidth,
    untitledTrack,
    emptyTracksHeight,
    timelineLabel,
  };
}
