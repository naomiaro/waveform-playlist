---
'@dawcore/transport': patch
---

`Transport`: `play()` without a start time resumes at the loop's start after a pause right after a loop wrap. It resumed up to the scheduler's lookahead before it, while `getCurrentTime()` read the loop's start. A count-in started from that pause leads to the same place (#1321).
