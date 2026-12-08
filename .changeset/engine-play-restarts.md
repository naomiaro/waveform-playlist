---
'@waveform-playlist/engine': patch
---

`EditorEngine.play(start, end)` while the engine is playing now starts the new play at `start`. On the native transport (`NativePlayoutAdapter`) the earlier play kept running, because the transport ignores `play()` while it plays: the engine now stops the adapter first. That stop is part of the restart and sends no `stop` event, Stop afterwards returns to the new start, and the end of an earlier bounded play no longer ends the new one. A restart the adapter refuses leaves the engine stopped, with a `stop` event, since the earlier play has ended.
