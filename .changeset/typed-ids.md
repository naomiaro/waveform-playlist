---
'@waveform-playlist/core': major
'@waveform-playlist/engine': major
'@waveform-playlist/browser': major
'@waveform-playlist/media-element-playout': major
'@waveform-playlist/playout': major
'@waveform-playlist/recording': major
'@waveform-playlist/spectrogram': major
'@waveform-playlist/ui-components': major
'@dawcore/components': patch
'@dawcore/midi': patch
'@dawcore/spectrogram': patch
'@dawcore/transport': patch
---

One id generator, in core, and types that tell a track's id from a clip's (#1313).

New in core: `createTrackId()`, `createClipId()` and `createAnnotationId()` (`track_`, `clip_`, `annotation_` and a UUIDv7), and the types `TrackId` and `ClipId`. Every package generates its new track, clip and annotation ids with them; the tail a take cuts off a clip still keeps that clip's id, with `-carve-…`.

**Breaking (types):** `ClipTrack.id` is a `TrackId`, `TrackClip.id` and `LoadingClip.id` a `ClipId`, and so is every public parameter, field and result that holds one. A `ClipId` where a `TrackId` belongs, or the reverse, no longer compiles. Any plain string is still accepted for both. The spectrogram worker's `registerAudioData()` keeps `string`: it takes any key for the audio, not only a clip's id.

**Breaking (shape of generated ids):** core's were the time and a random part, `MediaElementTrack`'s `track-<time>`, a recorded take's `clip-<time>` (two of one millisecond were the same), `<daw-track>`'s and a clip element's a bare UUID, and `<daw-annotation>`'s `annotation-<uuid>`. Saved ids keep working, and `box-label="id"` still treats the old annotation form as generated.

Making a track or clip needs the global `crypto` (`getRandomValues()`), which every browser and Node 20 have.

`<daw-editor>` works on a page served over plain HTTP from another machine: `<daw-track>`, `<daw-clip>` (now `<daw-audio-clip>` and `<daw-midi-clip>`) and `<daw-annotation>` called `crypto.randomUUID()`, which exists only in secure contexts, and none of the page's tracks loaded.

The peer ranges of `@waveform-playlist/engine` and `@dawcore/components` on `@waveform-playlist/core` are now `>=15.0.0-next.26 <16.0.0-0`, the first core with the generator.

`@waveform-playlist/browser` no longer depends on `uuid`, which it did not use.
