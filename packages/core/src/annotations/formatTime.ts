/**
 * The time both editors' annotation lists print (#1141), one formatter for
 * the React `AnnotationText` (and the `formatTime` it hands a custom row)
 * and dawcore's `<daw-annotation-list>`.
 */
import { formatRulerTime } from '../utils/timeRuler';
import { isPositiveFinite } from '../positiveFinite';

/**
 * `m:ss.mmm` below an hour and `h:mm:ss.mmm` from an hour, with hours that
 * keep counting: the time ruler's `formatRulerTime` at three digits, so a
 * millisecond that rounds up carries (59.9996 s is `1:00.000`) and a large
 * time is written in digits. A negative, `NaN` or infinite time, which the
 * annotation store refuses, is `0:00.000`.
 */
export function formatAnnotationTime(seconds: number): string {
  return formatRulerTime(isPositiveFinite(seconds) ? seconds : 0, 3);
}
