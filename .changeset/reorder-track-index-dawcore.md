---
'@dawcore/components': patch
---

`editor.reorderTrack(trackId, toIndex)` hands `toIndex` to the arrangement as given (#1027), so an index that is not a whole number throws the arrangement's `TypeError`, `[waveform-playlist] reorderTrack: toIndex must be an integer, got 1.5`, and moves nothing. The index is checked first, also for an id the arrangement does not hold, as `editor.arrangement.reorderTrack` checks it. Before, a fraction was cut to a whole number (`1.9` moved the track to 1), and `NaN`, an infinity, a numeric string (`'0'`), `null` or `undefined` warned and moved nothing. A whole number past either end still moves the track to that end, and a whole number with an id the arrangement does not hold (a track still waiting to enter included) still warns and moves nothing. The move buttons and the reorder drag pass whole numbers.

The `bpm` attribute and property are checked with `@waveform-playlist/core`'s `isValidTempo`, the one tempo rule: the same values are taken as before.
