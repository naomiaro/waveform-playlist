---
'@dawcore/components': patch
---

`<daw-editor>` now draws its tracks from the arrangement, also when the playout adapter throws on a change (#1010). The change stands in the arrangement, but the engine sends no `statechange` for it, and the editor used to redraw only from that event. Until the engine's next `statechange` (any change that worked, a track selection included):

- a moved clip stayed where it was;
- an added track had no row, and a removed track kept its row;
- a clip moved past the end left the timeline at its old length;
- a track added with its audio drew no waveform.

The track rows, the clips, the timeline's length, the waveforms and the load events now follow the arrangement, as in the React editor. The engine's `statechange` brings the playback state.

When `addClip()` or `addTrack()` adds audio that is already loaded and the adapter throws, the clip is announced with `daw-clip-ready` (and the track with `daw-track-ready`) before `daw-error`. The call still rejects with the adapter's error.

Other fixes:

- An editor with no adapter makes waveforms for the arrangement it is given, and, after a reconnect, for tracks added while it was out of the page.
- A clip's waveform no longer shows peaks made for a part that changed while they were being made (a trim followed by `updateClip`). A trim whose peaks failed is made again at the next change; before, it was not made again until the clip's part changed.
- The editor no longer keeps the peaks of a clip removed or swapped out while they were being made.
- A clip's waveform, when its peaks were still being made as the zoom (or `mono`) changed (its first peaks, or peaks after a trim away and back), is drawn at the new zoom. Before, its first peaks kept the zoom they were started at until the next zoom change; after a trim away and back, the older peaks of the same part could land last, at the old zoom, and stay until the next zoom change.
