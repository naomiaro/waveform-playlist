---
'@dawcore/components': patch
---

`<daw-editor>` now draws its tracks from the arrangement, also when the playout adapter throws on a change (#1010). The change stands in the arrangement, but the engine sends no `statechange` for it, and the editor used to redraw only from that event. Until the next change that worked:

- a moved clip stayed where it was;
- an added track had no row, and a removed track kept its row;
- a clip moved past the end left the timeline at its old length;
- a track added with its audio drew no waveform.

The track rows, the clips, the timeline's length, the waveforms and the load events now follow the arrangement, as in the React editor. The engine's `statechange` brings the playback state.

When `addClip()` or `addTrack()` adds audio that is already loaded and the adapter throws, the clip is announced with `daw-clip-ready` (and the track with `daw-track-ready`) before `daw-error`, and the call still rejects with the adapter's error. If the caller's signal aborts after the clip is ready, nothing changes.

Two smaller fixes come with it:

- An editor with no adapter makes waveforms for the arrangement it is given, and, after a reconnect, for tracks added while it was out of the page.
- The peaks of a clip are made once when several redraws come before the first result (a swap, or a connect with an adapter).
