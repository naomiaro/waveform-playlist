---
'@dawcore/transport': patch
---

`Scheduler` / `ClipPlayer`: a loop wrap no longer stops the ending pass's sources or schedules the next pass early. `Scheduler` invokes `onLoop` before `onPositionJump(loopStart, { wrap: true })` so `toAudioTime(loopStart)` maps to the loop boundary instead of the past, and `ClipPlayer` skips `silence()` on a wrap so sources already clamped to `loopEnd` finish playing (#1326).
