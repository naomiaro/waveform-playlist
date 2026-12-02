---
'@dawcore/components': patch
---

A `<daw-editor>` defined after its children now finds them (#981). The order in which the elements are defined no longer matters.

- When the editor connects, it registers the `<daw-track>` and `<daw-annotation-track>` elements already inside it. Until now it learned of them only from their deferred connected events. On a page that defined the data elements first, or whose editor script loaded in a later task, those events went out while the editor was still a plain element, so it drew no track and no annotation lane. On the usual load (the package entry from a module script, which defines `<daw-track>` before `<daw-editor>`), the tracks are now registered when the editor connects rather than a task later. Their own events still fire and change nothing, and each track and clip enters once.
- Before the editor is defined, it is a plain element and counts as no editor. `<daw-annotation-track>`'s `playActive()` warns that the editor is not defined yet; until now it threw a `TypeError`. The `<daw-track>` effects methods throw `<daw-track> effects API: its parent <daw-editor> is not defined yet` instead of a `TypeError`, and `effects` / `getEffectsState()` give no effects.
- A `<daw-keyboard-shortcuts>` inside an editor that is not defined yet has no preset shortcuts until the editor is defined (`customShortcuts` work from the start). Until now a preset key pressed before the definition threw inside the handler, reported with a warning and a `daw-error`.
- A `<daw-annotation-list time-display="bars">` whose track is in an editor that is not defined yet draws times, without the no-editor warning, and switches to bars once the editor is defined. Until now its render threw.
