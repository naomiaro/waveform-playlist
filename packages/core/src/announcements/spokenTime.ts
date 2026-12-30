/** Hundredths: as fine as an ear follows, and few enough digits to listen to. */
const PER_SECOND = 100;

const counted = (amount: number, unit: string): string =>
  `${amount} ${unit}${amount === 1 ? '' : 's'}`;

/**
 * A time in seconds as words, to the hundredth: `1 minute 4.5 seconds`. A
 * screen reader reads `01:04.500` as digits, or as a time of day.
 */
export function spokenTime(time: number): string {
  // Rounded once and split as whole hundredths: 59.999 is a minute.
  const hundredths = Number.isFinite(time) ? Math.max(0, Math.round(time * PER_SECOND)) : 0;
  const perMinute = 60 * PER_SECOND;
  const hours = Math.floor(hundredths / (60 * perMinute));
  const minutes = Math.floor(hundredths / perMinute) % 60;
  const seconds = (hundredths % perMinute) / PER_SECOND;
  const parts = [
    ...(hours > 0 ? [counted(hours, 'hour')] : []),
    ...(minutes > 0 ? [counted(minutes, 'minute')] : []),
    ...(seconds > 0 || (hours === 0 && minutes === 0) ? [counted(seconds, 'second')] : []),
  ];
  return parts.join(' ');
}
