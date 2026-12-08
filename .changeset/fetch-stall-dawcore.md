---
'@dawcore/components': patch
---

Pre-computed peaks and MIDI files that stop arriving fail after 30 seconds without data (#1074). There is no attribute for the time.

- `<daw-clip peaks-src>`: the editor warns (naming the file without its query string, fragment or credentials, also for a sample rate that does not match), draws the clip from its audio, and fetches the file again the next time it is needed. Before, the request stayed pending for ever, and every clip with the same `peaks-src` waited on it (each was drawn from its audio meanwhile).
- `<daw-player peaks-src>`: the player draws its scrubber without the peaks and fires `daw-ready`. Before, a request that stalled kept `daw-ready` from firing (one that failed already fired it).
- `editor.loadMidi(url, { stallTimeout })` rejects with an `Error` named `'TimeoutError'` and adds no tracks; `stallTimeout` sets the time in milliseconds (`Infinity` for no limit). A `stallTimeout` that is not a number above 0 rejects, for a `File` too. A signal passed where the options go, `loadMidi(url, signal)`, rejects with a `TypeError` that names the new shape.
- `editor.addTrack(config, signal)`, `editor.addClip(trackId, config, signal)` and `editor.loadFiles(files, signal)`, a signal where the options go, reject with the same `TypeError` and add nothing. The three methods take `{ signal }` since 0.0.39; before, a bare signal was read as options without one: the call added and loaded with no way to abort it.
- `null` options are options not given in `editor.addTrack`, `addClip`, `loadFiles` and `loadMidi`, as in the loaders: the call takes the defaults and returns its promise. Before, also in 0.0.39, `addTrack(config, null)` and `addClip(trackId, config, null)` threw a `TypeError` at the call, and `loadFiles(files, null)` and `loadMidi(source, null)` rejected with one.

The editor needs `@waveform-playlist/core` 14.0.0-next.5 or later (for `fetchPeaksFile`, `refuseSignalAsOptions`, `sourceLabel` and `assertTimeLimit`) and `@dawcore/midi` 0.0.7-next.5 or later (whose `parseMidiUrl` takes the signal and the stall limit in its options).
