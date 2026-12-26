---
'@dawcore/components': patch
---

New attribute `touch-optimized` on `<daw-editor>` (`touchOptimized`, off by default), the React editor's `touchOptimized` (#1264): a finger holds a clip header, a trim handle, an annotation's edge or a track's grip for 250 ms before it picks it up, so a swipe that starts there scrolls, and the trim handles are 24 px wide. The item moves once the finger has then moved more than 3 px.

A press on `<daw-editor>`'s timeline and the start of a drag do the same as in the React editor.

- A mouse or pen press while nothing plays shows the cursor there and clears the old range at once; before, at the release (#1257). A press that is cancelled puts both back. `daw-track-select`, `daw-seek` and `daw-selection` still come with the release; `daw-timeupdate` comes with the press, and again when it is cancelled.
- The release of a selection drag selects the pressed track (`daw-track-select`, then `daw-selection`), and a press on a clip's header or trim handle selects the clip's track (a finger's with `touch-optimized` once it has held, or at the release of a tap). Neither did.
- An annotation's edge and a track's grip start to move past 3 px, as a clip does, not at 3 px and at the first pixel (#1264). A grip selects its track then.
- A finger moves a clip by its header and drags an annotation's edge: the browser took both for a scroll.
- A snapped click or selection near the end is held to the end of the timeline drawn (#1287).
- A right press during a drag no longer cancels it, and the left release under a held right button ends the drag there.
- A second finger on the page cancels a press on the timeline.
- A clip, a trim handle or an annotation's edge off the snap grid that is picked up and put back stays where it is; a linked neighbour does too.

The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.21 <16.0.0-0`, the first core with these rules.
