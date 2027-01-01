---
'@waveform-playlist/core': minor
'@waveform-playlist/playout': patch
'@dawcore/transport': patch
'@dawcore/components': patch
---

An edit of a track that plays no longer leaves a gap in it, with the Tone.js adapter and with the native transport.

- A clip that is heard the same as before plays on. The Tone.js adapter started every clip of the track again when the track's first clip moved, was trimmed, or got a clip before it; the native transport did so at every edit of the track, and left a gap of 4 to 12 samples in many of them.
- The sources of a clip that did change are exchanged at one time, about 20 ms ahead. They were stopped and started "now", and when the audio thread rendered a block between the two, there was a gap of 128 to 256 samples, or the clip played that much late until it ended. The same holds for a clip that is moved to another track. For this the Tone.js adapter keeps the effects chain of an audio track that loses its last clip, as the native transport does: `trackEffects` is not called again for its next clip. The audio still changes from the old place to the new one with a hard cut.
- A track that is removed during a play, with either adapter, is heard until that same time, about 20 ms longer than before, and through its effects to the end; then its nodes go, and the cleanup of its `trackEffects` runs. It is the same edit as deleting all its clips. So a track that is replaced by another one leaves no gap, whichever of the two calls comes first. A pause, a stop, a seek and `setTracks` still end it at once. A track with effects that is added again under its own id within that time is silent until the new one sounds, up to about 20 ms: the two would share one effects chain.
- `<daw-editor>` takes the effects chain of a removed track apart once the track is silent, also the plugins in it. It needs this version of `@waveform-playlist/core`. With an effects chain of your own on `adapter.transport`, call `disconnectTrackEffects` after the track is removed, or not at all: before it, the rest of the track is heard without the effects.
- A track that is added during a play with the Tone.js adapter is heard from the position, as with the native transport. A clip the position was inside of was silent until the next play.
- A track that is added during a play with the native transport touches no other track. With the wrap of a loop scheduled, every track was started again.

A play of the native transport can begin late on a busy page, by a few milliseconds, for one track or for all of them. This release does not change that. An edited clip is on time, so it can then be a little ahead of the clips that began late.

The rules are in `@waveform-playlist/core`, for an adapter of your own: `isSameClipSound(a, b)` (whether two clips are heard as one) with its type `ClipSound`, `clipHandoverTime(context)`, `playsToHandover(source, trackSources, currentTime)` with `StartedSource`, and `clipJoinTime(join)` with `ClipJoin`.
