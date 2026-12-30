---
'@waveform-playlist/engine': minor
---

New `callPastAdapter(arrangement, call)` and its `AdapterFailure` type (#1224). The arrangement throws a listener's error (the engine's, when its playout adapter throws) to the caller after the change is made, so a call can throw and still have made its change. `callPastAdapter` runs one call and tells the two apart by the arrangement's `tracksVersion` and `mixerVersion`: after a change it returns `{ error }` (the change stands), and a throw that changed nothing (a refusal) is rethrown. `<daw-editor>` uses it to report the adapter's error with `daw-error`.
