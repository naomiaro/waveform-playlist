---
'@dawcore/components': patch
---

`editor.updateClip(id, { start })` and a `start` set on a live `<daw-clip>` move a loaded clip's `startTick` with its start, as `arrangement.moveClip()` does. The clip kept its old tick: the beats view drew it at its old place, and the next tempo change put it back there. A clip that was still loading was not affected.
