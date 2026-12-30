---
'@dawcore/components': patch
---

`editor.updateClip(id, { start })` and a `start` set on a live clip element move a loaded clip's `startBeat` with its start, as `arrangement.moveClip()` does. The clip kept its old place in the song: `NativePlayoutAdapter` played it at its old place, the beats view drew it there, and the next tempo change put its start back. A clip that was still loading was not affected.
