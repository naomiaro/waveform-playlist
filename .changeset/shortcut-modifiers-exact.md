---
'@waveform-playlist/core': major
'@waveform-playlist/browser': major
'@dawcore/components': patch
---

A keyboard shortcut without a modifier is its key alone, and the app's shortcuts are matched before the built-in ones (#823).

- core (breaking): `matchesKeyBinding` and `handleKeyboardEvent` are exact about Ctrl, Meta and Alt. A modifier a `KeyboardShortcut` / `KeyBinding` leaves unset must not be held (it used to match any state), so `{ key: 's' }` no longer runs on Cmd+S. `shiftKey` is unchanged: unset matches either state. For a shortcut on Ctrl+K and Cmd+K, list two.
- core: the built-in key bindings of both editors are exported: `DEFAULT_PLAYBACK_SHORTCUTS`, `DEFAULT_SPLITTING_SHORTCUTS`, `DEFAULT_UNDO_SHORTCUTS` (beside `DEFAULT_ANNOTATION_SHORTCUTS`), and `bindShortcuts(bindings, handlers)`, which makes `KeyboardShortcut`s of them.
- browser (breaking): Space, Escape, `0`, S and the annotation keys run nothing with Ctrl, Cmd or Alt held (Cmd+S used to split a clip and Ctrl+0 to rewind, both preventing the browser's own shortcut), Space and S nothing with Shift, and undo and redo nothing with a further modifier. `<KeyboardShortcuts additionalShortcuts>` and `usePlaybackShortcuts({ additionalShortcuts })` are matched before the built-in playback, split and undo keys: one on a built-in's combination runs in its place, where it used to be ignored.
- dawcore: `customShortcuts`, the remap maps of `<daw-keyboard-shortcuts>` and `<daw-annotation-track>`'s `annotationShortcuts` follow the same exact rule (a binding of `{ key: 'k' }` no longer runs on Cmd+K); the presets no longer run with Alt held, nor Space and S with Shift; `customShortcuts` are matched before the presets. The presets are core's bindings, the same keys as React's.

Upgrade entries: "A shortcut without a modifier is its key alone, and your shortcuts are matched first" in the React upgrade guide, and "A key binding without a modifier is its key alone" in `@dawcore/components`' README.
