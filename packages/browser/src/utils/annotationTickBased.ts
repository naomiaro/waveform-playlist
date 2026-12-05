/**
 * The React editor edits annotations in seconds. A tick-based annotation's
 * seconds are a cache of its ticks (the store judges its list on them, #960),
 * so the drag and the boundary keys refuse to change its times, with this warning,
 * rather than leave its ticks and seconds disagreeing. Editing ticks in React
 * is #1099.
 */
export function warnTickBased(id: string): void {
  console.warn(
    '[waveform-playlist] annotation "' +
      id +
      '" is tick-based: the React editor edits seconds-based annotations only. ' +
      'The change is refused.'
  );
}
