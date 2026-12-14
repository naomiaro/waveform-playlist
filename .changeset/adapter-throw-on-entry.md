---
'@dawcore/components': patch
---

A playout adapter that throws while a track enters fails no entry (#1130). The arrangement has made the change by then, so the track stays: the editor goes on, logs the adapter's error with `console.error` and sends no `daw-track-error`. A `<daw-clip>` the page moved into the entering track arrives on it (it was on neither track), `loadFiles()` lists the file in `loaded` (it was in `failed`), and `loadMidi()` keeps every track of the call (it rejected, and left behind the track the adapter threw on). `editor.addTrack()` still rejects with the adapter's error, and the track stays. A track the arrangement refuses is reported as before. See the upgrade notes in the README.
