---
'@waveform-playlist/core': major
---

`registerShortcutsFirst(editor, takes)` and `takenByShortcutsFirst(editor, event)`, which was `takenBeforeAnnotationKeys(event)`, take the editor as their first argument: a check that takes a key before the annotation keys is asked only by the annotation widgets of the editor it is registered for (#1170). The editor is a `<daw-editor>` element, or in React the provider's `usePlaybackRefs().currentTimeRef`; with `null` nothing is registered and nothing goes first. Before, the checks were one set for the whole page. The registry's key on `globalThis` is now `/v2`: two copies of this version share it, and a copy of core 14 keeps its own.
