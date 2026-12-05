---
'@waveform-playlist/core': major
'@waveform-playlist/engine': major
---

**`createClipFromSeconds` and `createClipFromTicks` without a `duration` give the rest of the source after `offset`** (#1065), counted on the clip-time grid. They gave the whole source's length whatever the `offset`, so a clip with an `offset` above 0 ran that far past the end of its audio. A clip with an `offset` of 0, or with a `duration`, is unchanged. Without a `duration`, an `offset` at or past the end of the source leaves no length and throws a `RangeError` (`createClipFromSeconds: offset 12 is at or past the end of the source (10 s); give a duration, or an offset inside the source`). Each error of `createClipFromTicks` now begins `createClipFromTicks:`, not `createClipFromSeconds:`.

**Clip times end at 2^22 seconds (4,194,304 s, about 48 days; #1066).** Below that limit a clip's end, stored as its start and its duration in seconds, reads back as the exact grid unit an edit stored; above about 7.98 million seconds it can read back a unit off. A clip's `start`, `offset`, end (`start + duration`) and end in the source (`offset + duration`) at or past it:

- are refused with a `RangeError` by `createClipFromSeconds` and `createClipFromTicks` (`createClipFromSeconds: start must be less than 4194304 seconds (2^22, about 48 days), got …`; a time less than half a grid unit below the limit, whose unit is the limit's, adds `, which is 4194304 on the clip-time grid`), and by the arrangement for a loaded clip (`[waveform-playlist] Track "…", clip "…": …`);
- leave a loading clip unusable when its audio arrives (its source is `failed` with that message).

A move to the right and a right trim stop one grid unit before the limit, as they stop at 0 and at a neighbour (`constrainClipDrag`, `constrainBoundaryTrim`); a split or a left trim keeps the end in the source. The engine's `setTempo` throws a `RangeError` before anything changes when the new tempo would move a clip with a `startTick` to the limit or past it (`[waveform-playlist] setTempo(30): Track "…", clip "…": start must be less than …`). To check it, the engine asks the adapter's new optional `PlayoutAdapter.previewTempo(bpm, atTick?)`, which returns `ticksToSeconds` as it would be after the change. Without an adapter's `ticksToSeconds` the engine has one tempo and checks it exactly; with an adapter that has no `previewTempo`, a tempo with no `atTick` is checked at that one tempo for the whole timeline, and one with an `atTick` is not checked. So with no adapter, or one that has `previewTempo` (`NativePlayoutAdapter`), every edit of a valid clip gives valid clips. `audioTrack()` refuses a time at the limit too, with a message that begins `audioTrack:`.

New in core: `CLIP_TIME_LIMIT_SECONDS`, `CLIP_TIME_LIMIT_UNITS`, `clipTimeOverLimit(clip)` (the first of `'start'`, `'offset'`, `'end'`, `'sourceEnd'` at or past the limit, else `null`; type `ClipTimeOverLimit`) and `clipTimeLimitMessage(which, clip)`. `loadingClipSpan` returns `null` for a start at or past the limit, and an unknown end for an end, on the timeline or in the source, there.

For code written against `@next`: the arrangement allowed times up to about 31.9 million seconds, the largest at which a time's grid units were a safe integer.
