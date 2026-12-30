import { shownValue, timeAxis, type TimelineAxisKind } from '@waveform-playlist/core';
import { warnOnce } from '../components/partWarnings';

/** The `timelineAxis` prop of both providers: what is not one of core's draws even time. */
export function drawnAxisKind(
  given: TimelineAxisKind | null | undefined,
  provider: string
): TimelineAxisKind {
  if (given == null) return timeAxis;
  if (typeof given.create === 'function') return given;
  try {
    if (process.env.NODE_ENV !== 'production') {
      warnOnce(
        `<${provider} timelineAxis> takes core's timeAxis or beatsAxis, not ${shownValue(given)}: ` +
          'time is spaced evenly.'
      );
    }
  } catch {
    // No `process` (no bundler): a production page.
  }
  return timeAxis;
}
