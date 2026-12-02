---
'@dawcore/midi': patch
---

`MidiLoadOptions.undoable` (#994): `editor.loadMidi(src, { undoable: false })` adds the tracks with no undo step, for content the page loads itself; left out, one call is one undo step. `MidiLoadResult.trackIds` is documented as the ids of the tracks added (no `<daw-track>` element has been created since #848).
