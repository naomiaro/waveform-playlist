---
'@dawcore/transport': patch
---

`Transport`: a pause during a count-in keeps the position the count-in was leading to. It read as the time the count-in had run (or as the start of a loop that had wrapped, when that was later), and the next `play()` without a start time began at the wrong place. The engine's position follows the adapter's, so it was wrong too (#1323).

The listeners of a count-in can act on the transport. In `countInEnd`, `getCurrentTime()` reads where playback begins (it read the time the count-in had run), a pause or a stop keeps playback from beginning (`play` was emitted all the same), and a seek is where it begins (it was undone). After a pause, a stop or a seek in a `countIn` listener no further beat of that count-in is heard or announced, also when the timer was late.
