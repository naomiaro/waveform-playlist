---
'@dawcore/spectrogram': patch
---

The worker pool gives a worker the channel it computes with a clip's first request that is not mono, not when the audio is registered: a clip only drawn as its mono mix is held once. The channel is copied from the worker that holds the whole clip, so the arrays passed to `registerAudioData()` are read only during that call. Before, a clip with three or more channels could fail to draw in Firefox once it had been played. A mono request also works on a pool made with 0 workers.
