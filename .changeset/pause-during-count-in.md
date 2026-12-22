---
'@dawcore/transport': patch
---

`Transport`: a pause during a count-in keeps the position the count-in was leading to. It read as the time the count-in had run (or as the loop's start, after a loop wrap), and the next `play()` without a start time began at the wrong place. The engine's position follows the adapter's, so it was wrong too (#1323).
