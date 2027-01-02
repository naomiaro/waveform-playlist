---
'@waveform-playlist/core': minor
'@dawcore/transport': patch
'@dawcore/wam': patch
---

A play of the native transport begins every track at one time.

- `play()`, and a `seek()` during playback, tell everything that plays to start at one time a little ahead: 10 ms and the audio context's `baseLatency` after the call, or 25 ms where the context reports none (Firefox). They started it "now", and on a busy page the audio thread could render a buffer between two starts: one track was then 128 or 256 samples behind another, or all of them behind the position, until the next play. The position rests until the sound begins, and the end of a play, loops, the metronome and recorded takes count from there. A seek during playback is silent for that time.
- `setTracks()` of the transport or its adapter during a play exchanges all tracks at one time without a gap. What sounds of a track that has or had an effects chain is silent for the 20 to 35 ms until then, and as long as such calls follow each other faster than that (`updateTrack()` leaves it sounding). An engine calls it only when no track stays, and not for an app's `arrangement.setTracks()` that changes some. The tracks were stopped and started again "now": a few milliseconds were silent, and tracks could be apart.
- A loop or an end that is changed shortly before the loop goes back (within the `schedulerLookahead`) no longer starts the clips again: what sounds plays on. Less than 20 to 35 ms before it, everything starts again at one time, as after a seek.
- `clipHandoverTime(context)` in core is 35 ms ahead where the context reports no `baseLatency` (Firefox), with either adapter. It was 20 ms there, and on a busy page an edited, added or replaced track could be 64 samples late, mostly when two edits followed each other closely. In Firefox an edit during a play is heard that much later, and a replaced track with effects is silent for about 35 ms. Core exports the 15 ms it counts there, as a play does, for an adapter of your own: `UNREPORTED_BASE_LATENCY_SECONDS`.
- Edits of any kind that follow each other within 20 to 35 ms leave no silence, nor is a clip heard twice: until an edit takes over, the song is heard as it was. That holds for a track that is added, or gets another id, and is then edited at every frame. So a clip that is deleted less than that before a loop goes back into it is heard after that for the rest of that time, and one that is deleted right after `play()`, before it is heard, for about 10 ms.
- For an adapter of your own, core's `playsToHandover(source, handover, currentTime)` gets the time at which the edit takes over in place of a list of sources, and `ClipJoin` has no `currentTime`.
- A tempo change of a `Transport` used directly, during a play with an end and a loop: the play ends at its end, where it could go back to the loop's start once more or go on for ever, and a clip that begins where the scheduling has just got to is heard once. It could be heard twice, or not at all.
- A play that was to end where the loop ends, and is given a later end or none (`setPlayEnd`), loops. It went on past the loop.
- A clip that is edited in the last moment before the end of a play is heard when that end is then moved later. It was silent until the next play.
- The first click of a count-in is on time. It came with the first tick of the timer, about 30 to 45 ms late, and the first beat was short by as much. The `countIn` events come when they did.
- `Clock.start(ahead?)` (one of the exported low-level parts): the clock runs from `ahead` seconds after the call, and the position rests until then. Without it nothing changes. A negative number, or one that is not finite, throws.
- `createWamTransportBridge` tells the plugins again when the position has moved against the audio clock, so that `currentBarStarted` is exact once the sound of a play has begun. It told them only when the position had gone back.
