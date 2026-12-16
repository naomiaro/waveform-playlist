---
'@dawcore/components': patch
---

`<daw-editor>` draws its tracks from the arrangement, also when the playout adapter throws on a change (#1010). The change stands in the arrangement and the engine sends no `statechange` for it; the editor used to redraw only from that event, so a clip moved past the end left the timeline at its old length, and a track added with its audio drew no waveform. The track rows, the timeline's length, the waveforms and the load events now follow the arrangement, as in the React editor; the engine's `statechange` brings the playback state. A clip `addClip()` adds while the adapter throws is announced with `daw-clip-ready`, and the call still rejects with the adapter's error. A reconnected editor with no adapter draws the waveforms of tracks added while it was out of the page.
