import { shownValue, storedSelection, type StoredSelection } from '@waveform-playlist/core';

/**
 * The selection an app's `setSelection(start, end)` asks for, under either
 * provider (core's `storedSelection`, `<daw-editor>`'s rule too): in order, at
 * 0 or later. `null`, with a warning, unless both times are finite numbers;
 * the call then changes nothing.
 */
export function requestedSelection(start: number, end: number): StoredSelection | null {
  const stored = storedSelection(start, end);
  if (stored === null) {
    console.warn(
      `[waveform-playlist] setSelection(${shownValue(start)}, ${shownValue(end)}): ` +
        'not two finite numbers — the selection stays as it is'
    );
  }
  return stored;
}
