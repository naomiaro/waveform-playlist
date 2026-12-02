---
'@dawcore/components': patch
---

Two doc comments in the published types are corrected; no behaviour changes. `DawTrackUpdateDetail.changed` no longer says the editor sends mixer values from `daw-track-update` (the element's setters ask the editor, which writes the arrangement; the editor reads only `renderMode`, `spectrogramConfig` and `src` from the event) and lists `'panLaw'`. `TrackConfig.midi` no longer says a `<daw-clip>` element is created: `addTrack` creates no element, and the notes change through `editor.updateClip`, whose comment now lists the MIDI fields.
