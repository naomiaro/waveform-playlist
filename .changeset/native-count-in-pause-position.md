---
'@dawcore/transport': patch
---

`Transport`: `pause()` during a count-in keeps the position. `getCurrentTime()` read how long the count-in had run (or the start of a loop that had wrapped earlier), and the next `play()` without a start time began there (#1323).
