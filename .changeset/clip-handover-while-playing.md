---
'@waveform-playlist/core': minor
'@waveform-playlist/playout': patch
'@dawcore/transport': patch
---

An edit of a track that plays no longer leaves a gap in it, with the Tone.js adapter and with the native transport.

- A clip that is heard the same as before plays on. The Tone.js adapter started every clip of the track again when the track's first clip moved, was trimmed, or got a clip before it; the native transport did so at every edit of the track, and left a gap of 4 to 12 samples in many of them.
- The sources of a clip that did change are exchanged at one time, about 20 ms ahead. They were stopped and started "now", and when the audio thread rendered a block between the two, there was a gap of 128 to 256 samples, or the clip played that much late until it ended. The same holds for a clip that is moved to another track. For this the Tone.js adapter keeps the effects chain of an audio track that loses its last clip, as the native transport does: `trackEffects` is not called again for its next clip. When the old track is removed right after the move, with either adapter, the clip still sounds until the other track takes over, and the track's nodes and the cleanup of its `trackEffects` go then, about 20 ms later. The audio still changes from the old place to the new one with a hard cut.
- A track that is added during a play with the Tone.js adapter is heard from the position, as with the native transport. A clip the position was inside of was silent until the next play.
- A track that is added during a play with the native transport touches no other track. With the wrap of a loop scheduled, every track was started again.

A play of the native transport can begin late on a busy page, by a few milliseconds, for one track or for all of them. This release does not change that. An edited clip is on time, so it can then be a little ahead of the clips that began late.

The rules are in `@waveform-playlist/core`, for an adapter of your own: `isSameClipSound(a, b)` (whether two clips are heard as one) with its type `ClipSound`, `clipHandoverTime(context)`, `playsToHandover(source, trackSources, currentTime)` with `StartedSource`, and `clipJoinTime(join)` with `ClipJoin`.
