---
'@waveform-playlist/core': minor
'@waveform-playlist/engine': major
'@waveform-playlist/browser': patch
'@waveform-playlist/recording': patch
'@dawcore/components': patch
---

Clips on a track do not overlap (#859).

engine: a track whose clips overlap is refused where it enters: `createArrangement`, the arrangement's `setTracks`, `addTrack` and `updateTrack`, and `EditorEngine`'s `setTracks`, `addTrack` and `updateTrack` throw before changing anything (`Track "<id>": clip "<a>" overlaps clip "<b>". Clips on a track cannot overlap.`). Clips that touch are accepted. A clip still loading counts where its length is known (a `duration`, or `waveformData`) and, where it is not, at its start. Before, overlapping clips were accepted and played on top of each other. New exports: `findClipOverlap(clips)` (the first two clips of a list that overlap, or null), `trackClipSpans(clips, sampleRate)` and the type `ClipSpan` (what a move or a trim collides with), `ClipOverlap`.

engine: a move or a trim stops at a clip still loading, as at a loaded one; before, an edit released next to one left the two overlapping once its audio came. A clip whose audio arrives and runs into the next clip (its length was not known, or its audio is longer than its peaks) ends where the next clip starts, with a warning, in the current tracks and in every undo and redo state, each against its own neighbours.

engine: `constrainClipDrag` and `constrainBoundaryTrim` never push a clip: a bound only stops a change towards it, so a delta of 0 changes nothing, and a clip that already overlaps a neighbour, starts before 0 or is shorter than the minimum can move or trim away from it and not further in. Before, a move of 0 next to an overlapping clip committed a negative start, a trim of 0 shortened the clip, and any trim of a clip shorter than the minimum (0.1 s) lengthened it to the minimum. For clips that do not overlap, start at or after 0 and are at least the minimum long, the result is the same as before (600,000 random cases compared exactly with the functions on `dev`). Their `sortedClips` parameter is `readonly ClipSpan[]` (an `AudioClip[]` is one).

core: `loadingClipSpan(clip, sampleRate)` and the type `LoadingClipSpan`: where a clip still loading lies, in samples. `carveTrackClipRange(clips, start, end, sampleRate)`: a punch-in over loaded and loading clips.

browser: `ClipCollisionModifier` collides with clips still loading; its `tracks` option takes the arrangement's tracks (`() => arrangement.getTracks()`, which `ClipInteractionProvider` now passes) as well as loaded tracks. A trim preview is drawn again when the tracks change under it (audio arriving next to the clip), so a release with no move after it commits what is shown. A clip still loading is drawn where the edits collide with it (`loadingClipSpan`; within a sample of before).

recording: a take recorded over a clip still loading (one an Undo brought back during the take) trims, removes or splits it, as it does a loaded clip; before, it was kept under the take.

dawcore: a `<daw-clip>` that overlaps an earlier clip of its track when the track enters, a clip moved into a track where it would overlap, and a change of a clip's `start`, `duration` or `offset` (`updateClip`, the property, the attribute) that would make it overlap are refused with `daw-clip-error`, as a clip of the wrong kind is; the track enters with its other clips. A clip drag stops at a clip still loading, and a move or trim is drawn again when the arrangement changes under it. A take carves a clip still loading, as in recording.
