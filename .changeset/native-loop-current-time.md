---
'@dawcore/transport': patch
---

`Transport`: a play that starts before the loop now reports its real position. `getCurrentTime()`, `getCurrentFrame()` and the `tick` event read the loop start until the playhead reached the loop, so `<daw-editor>`'s playhead and time readouts stood still. The position is held at the loop start only right after a wrap. A context re-base during such a play no longer moves the audio to the loop start (#1286).
