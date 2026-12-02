---
'@dawcore/components': patch
---

A `<daw-editor>` defined in a later task than its `<daw-track>` and `<daw-annotation-track>` children now finds them (#981). Whether the editor is defined before or after them no longer matters.

- When the editor connects, it registers the `<daw-track>` and `<daw-annotation-track>` elements already inside it. Until now it learned of them only from their deferred connected events. On a page that defined the data elements in an earlier script than the editor, or whose editor script loaded later, those events went out while the editor was still a plain element, so it drew no track and no annotation lane.
- On the usual load (the package entry from a module script, which defines `<daw-track>` before `<daw-editor>` in one task), the tracks are now registered when the editor connects rather than a task later. Their own events still fire and enter nothing again, and each track and clip enters once.
- A `<daw-clip>` defined after its `<daw-track>` entered the arrangement now enters once it is defined. Like the page's tracks, it makes no undo step when it enters an empty history; after an edit it is one, as an appended clip is. Until now the track's entry read the plain element as a MIDI clip with no source, with the console warning `Error in an arrangement subscriber: TypeError: clip._setDetached is not a function`. On an audio track that was a `daw-clip-error`. On a `kind="midi"` track it was an empty MIDI clip with no start or length, and once `<daw-clip>` was defined the clip entered a second time, as an undo step.
- An `editor.arrangement` set before the editor is defined is now played. Until now the value stayed on the plain element and hid the property: `editor.arrangement` returned it while the editor played its own arrangement. A value that is not an arrangement is reported (`reportError()`, as the browser reports an exception thrown while an element upgrades) and the editor plays its own; after the upgrade the setter still throws a `TypeError`.
- Before the editor is defined, it is a plain element and counts as no editor:
  - `<daw-annotation-track>`'s `playActive()` warns that the editor is not defined yet. Until now it threw a `TypeError`.
  - The `<daw-track>` effects methods throw `[waveform-playlist] <daw-track> effects API: its parent <daw-editor> is not defined yet`; until now they threw a `TypeError`. `effects` is `[]` and `getEffectsState()` resolves `[]`; until now both threw a `TypeError`.
- A `<daw-keyboard-shortcuts>` inside an editor that is not defined yet has no preset shortcuts until the editor is defined (`customShortcuts` work from the start). Until now a preset key pressed before the definition threw inside the handler, reported with a warning and a `daw-error`.
- A `<daw-annotation-list time-display="bars">` whose track is in an editor that is not defined yet draws times, without the no-editor warning, and switches to bars once the editor is defined. Until now its render threw.
