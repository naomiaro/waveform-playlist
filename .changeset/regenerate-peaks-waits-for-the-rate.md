---
'@dawcore/components': patch
---

`<daw-editor regenerate-peaks>` with no `adapter` no longer generates peaks to replace pre-computed ones at another sample rate than the one it assumes: it draws those, scaled, and decides when the adapter's rate is known, as the React editor does. Before, it read the whole audio of such a clip, for nothing when the adapter then had the rate of the peaks. At a zoom the peaks reach at their own rate and not at the assumed one, the clip is blank until the adapter is set. A clip with no pre-computed peaks, and one whose peaks are too coarse for the zoom at their own rate, are generated without an adapter as before, and the other clips of the same audio are then drawn from those too. Two rarer faults of an editor that is moved in the page are fixed: peaks that were ready just as it moved were kept but not drawn until the next zoom, and an adapter, an edit and a move in one task left a clip cut for the sample rate of the adapter that is gone.
