---
'@dawcore/transport': patch
---

Playback timing in `Transport` (#1326):

- Each pass of a loop is heard to the loop's end. A pass was cut when the next one was scheduled, up to the scheduler's lookahead (0.2 s) before the end: a clip that starts before the loop went back to the loop's start that much too early, and a clip that starts inside it was silent until the end. A loop shorter than the lookahead plays its passes one after the other.
- A pass starts exactly at the end of the one before. It could start 128 samples or more late, when the context's clock moved on during the scheduling.
- A loop switched off, or whose end is moved, while a clip plays: the clip plays on. It was silent from the old end.
- A tempo change while a loop plays: the passes keep to the loop's new times. They were cut or silent, because clips were still ended at the old ones. A position that a faster tempo puts past the loop's end goes on inside the loop at once.
- `getCurrentTime()`, `getCurrentFrame()` and the `tick` event report the position that is heard: at a wrap they go back to the loop's start when it is heard, not up to 0.2 s before. A pause in that time resumes at the end of the pass. It resumed up to 0.2 s before the loop's start, while the position read the loop's start.
- A play or a seek at or past the loop's end goes on without looping, also on a transport used by itself.
- `addTrack()`, `updateTrack()` and `setTracks()` while playing: the tracks go on from the position. They were silent until the next clip started.
- A clip that starts exactly where a play or a seek starts is heard at once, not up to 25 ms (one timer tick) late.
- A play with an end time stops its clips at that time, not up to one tick after it.
- After a count-in, playback begins on the bar, not up to one tick after it. It is scheduled up to two ticks (50 ms) ahead; `countInEnd` and `play` are emitted once the bar has come, as before, and until then `isCountingIn()` is `true` and the position is held.
- A `seek()` during a count-in leaves the position at the seek's target. It ran on from there while nothing played.
- After the timer has been held up for longer than the lookahead, a late clip starts as far in as it is late, so it stays in time with the others, and the metronome drops the clicks it missed.

`ClipPlayer`: the constructor no longer takes a `SampleTimeline`, and `setLoop()` and `setLoopSamples()` are gone: the jump at a wrap stops the clips. `onPositionJump()` stops its sources at the time the new position is heard; call `silence()` to stop them now. New: `restartTracks()` and `setPlayEnd()`. `Scheduler`: `onLoop` is called before the listeners' `onPositionJump()`. It gets a fourth argument, how far the clock has to move. New: `scheduledTo` and `loop`. `Clock`: new `shift()`.
