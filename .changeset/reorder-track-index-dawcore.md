---
'@dawcore/components': patch
---

`editor.reorderTrack(trackId, toIndex)` hands `toIndex` to the arrangement as given (#1027), so an index that is not a whole number throws the arrangement's `TypeError`, `[waveform-playlist] reorderTrack: toIndex must be an integer, got 1.5`, and moves nothing. Before, a fraction was cut to a whole number (`1.9` moved the track to 1), and `NaN` or an infinity warned and moved nothing. A whole number past either end still moves the track to that end, and an id the editor does not list still warns. The move buttons and the reorder drag pass whole numbers.

The `bpm` attribute and property are checked with `@waveform-playlist/core`'s `isValidTempo`, the one tempo rule: the same values are taken as before.
