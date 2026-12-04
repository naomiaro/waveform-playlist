---
'@waveform-playlist/core': major
'@waveform-playlist/engine': major
---

**`createClipFromSeconds` and `createClipFromTicks` without a `duration` give the rest of the source after `offset`** (`sourceDuration - offset`, #1065). They gave the whole source's length whatever the `offset`, so a clip with an `offset` above 0 ran that far past the end of its audio. A loading clip and `audioTrack()` already ended with the audio. A clip with an `offset` of 0, or with a `duration`, is unchanged.

**Clip times end at 2^23 seconds (8,388,608 s, about 97 days; #1066).** Below that limit every unit of the clip-time grid is exact as a time in seconds. A clip's `start`, `offset`, end (`start + duration`) and end in the source (`offset + duration`) at or past it:

- are refused with a `RangeError` by `createClipFromSeconds` and `createClipFromTicks` (`createClipFromSeconds: start must be less than 8388608 seconds (2^23, about 97 days), got …`), and by the arrangement for a loaded clip (`[waveform-playlist] Track "…", clip "…": …`);
- leave a loading clip unusable when its audio arrives (its source is `failed` with that message).

Before, the arrangement allowed times up to about 31.9 million seconds, the largest at which a time's grid units were a safe integer.

A move to the right and a right trim stop one grid unit before the limit, as they stop at 0 and at a neighbour (`constrainClipDrag`, `constrainBoundaryTrim`); a split or a left trim keeps the end in the source, so every edit of a valid clip gives valid clips. New in core: `CLIP_TIME_LIMIT_SECONDS`, `CLIP_TIME_LIMIT_UNITS`, `clipTimeOverLimit(clip)` (the first of `'start'`, `'offset'`, `'end'`, `'sourceEnd'` at or past the limit, else `null`; type `ClipTimeOverLimit`) and `clipTimeLimitMessage(which, clip)`. `loadingClipSpan` returns `null` for a start at or past the limit, and an unknown end for an end there.
