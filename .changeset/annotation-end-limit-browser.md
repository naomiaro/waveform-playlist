---
'@waveform-playlist/browser': patch
---

An annotation edge dragged under the multitrack view, and the boundary keys of `<KeyboardShortcuts annotations>`, stop an end at the last time below 2^22 seconds, the limit of an annotation's times, through `@waveform-playlist/core`'s boundary math (#1141). Before, they took an end past it and the store held it. The JSDoc of the `duration` option of `useAnnotationDragHandlers` and `useAnnotationKeyboardControls` says so.
