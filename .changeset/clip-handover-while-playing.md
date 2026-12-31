---
'@waveform-playlist/core': minor
'@waveform-playlist/playout': patch
'@dawcore/transport': patch
---

An edit of a track that plays no longer leaves a click or a delay in it, with the Tone.js adapter and with the native transport.

- A clip that is heard the same as before plays on. The Tone.js adapter started every clip of the track again when the track's first clip moved, was trimmed, or got a clip before it; the native transport did so at every edit of the track, and left a gap of 4 to 12 samples in many of them.
- The sources of a clip that did change are exchanged at one time, about 20 ms ahead. They were stopped and started "now", and when the audio thread rendered a block between the two, there was a gap of 128 to 256 samples, or the clip played that much late until it ended.
- A track that is added during a play with the Tone.js adapter is heard from the position, as with the native transport. A clip the position was inside of was silent until the next play.

The rules are in `@waveform-playlist/core`, for an adapter of your own: `isSameClipSound(a, b)` (whether two clips are heard as one) with its type `ClipSound`, and `clipHandoverTime(context)`.
