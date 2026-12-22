---
'@dawcore/components': patch
---

A press on `<daw-editor>`'s timeline and the start of a drag do the same as in the React editor.

- A mouse or pen press while nothing plays shows the cursor there and clears the old range at once; before, at the release (#1257). A press that is cancelled puts both back. The events still come with the release.
- The release of a selection drag selects the pressed track (`daw-track-select`, then `daw-selection`), and a clip move or trim selects its track when it starts. Neither did.
- An annotation's edge starts to move past 3 px, as a clip does, not at 3 px (#1264).
- A finger moves a clip by its header and drags an annotation's edge: the browser took both for a scroll.

The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.19 <16.0.0-0`, the first core with `isPastDragThreshold`.
