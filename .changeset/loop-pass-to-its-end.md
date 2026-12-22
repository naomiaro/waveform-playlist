---
'@dawcore/transport': patch
---

`Transport`: each pass of a loop is heard to the loop's end. A pass was cut when the next one was scheduled, up to the scheduler's lookahead (0.2 s) before the end: a clip that starts before the loop went back to the loop's start that much too early, and a clip that starts inside it was silent until the end. A loop shorter than the lookahead plays its passes one after the other (several could be scheduled for the same time) (#1326).

`Scheduler`: `onLoop` is called before the listeners' `onPositionJump()`, and for a second wrap in one `advance()` with the time the first one moved the clock to. `ClipPlayer.onPositionJump()` stops its sources at the time the new position is heard, not always at once; call `silence()` to stop them now.
