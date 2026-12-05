---
'@waveform-playlist/core': patch
'@waveform-playlist/engine': patch
'@waveform-playlist/recording': patch
'@dawcore/components': patch
---

**A punch-in drops at once the part of a clip still loading that it leaves with nothing of its peaks (#1067).** When a take's range ends a few grid units before the end of a clip still loading whose length comes from its peaks, the part after the take had less than a grid unit of them left after its offset: it was kept as a clip of unknown length (and removed only when its audio arrived). core: `carveTrackClipRange(clips, start, end)` returns `{ clips, dropped }` (type `CarvedTrackClips`) and no longer keeps such a tail; `dropped` holds it, under its own id (`<id>-carve-<range end in grid units>` when the part before the range is kept, the clip's id otherwise). engine: the arrangement's `updateTrack(trackId, next, options?)` takes `{ removedClips }` (type `ArrangementUpdateTrackOptions`), clip ids the update removed, and lists them in that change's `removedClips` under the track's id; an id the new track still holds throws an `Error`, a list that is not of strings a `TypeError`, before anything changes. recording: a take passes the tails it dropped, so `change.removedClips` names them. dawcore: a take passes them too, and each fires `daw-clip-error` with its own message (`clip "<id>": a recording covered the rest of this clip's audio (its peaks end where the take ends); the part after the take is removed`); a clip removed when its audio arrives keeps its message.

core: new `fitClipToSource(clip, sourceSeconds)` (type `ClipSourceFit`): a clip's duration fitted to its source on the clip-time grid (the rest of the source without a duration; cut at the end, with the overrun in units, past it; null for an offset at or past the end). `audioTrack()` and the arrangement, when a loading clip's audio arrives, both fit by it; what each does is unchanged.

For code written against `@next`: `carveTrackClipRange` returns `{ clips, dropped }` instead of the list of clips; pass `dropped.map((c) => c.id)` to `updateTrack`'s `removedClips`.
