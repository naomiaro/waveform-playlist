# Selection drag and keyboard shortcuts

Notes of Browser Package (`@waveform-playlist/browser`). Read before changing the selection drag, `useSelectionDrag`, or a keyboard shortcut.

## Shortcuts Yield to the Focused Control

`handleKeyboardEvent` (core) skips a shortcut when `keyBelongsToFocusedControl(event)`: every `<input>` type, `textarea`, `select` and contenteditable keep every key; `Escape` belongs to an open modal `<dialog>` or `aria-modal` container, on the composed path OR anywhere in the document (clicking the dialog's padding leaves focus on `<body>`); `Space`/`Enter` belong to a focused native `<button>` (not when `disabled`) or `<summary>`, and `Enter` alone to an `<a href>` (a link does not use Space). A hidden `aria-modal` container is ignored. Note every `<input>` type blocks ALL shortcuts, including undo and split, while focused.

- **How the control got focus makes no difference (maintainer, 2026-11-11).** There is no pointer exception (a clicked button, slider or dropdown that leaves Space as play/pause): a clicked control still has focus, and a focused native control must behave as it does on any other page. Do not add focus-source tracking or use `:focus-visible` for behaviour; it is for drawing the ring only, and Chromium makes the focused element match it as soon as any key is pressed anyway.
- Consequence to remember when writing examples and tests: after clicking Mute, Space toggles Mute; Space is play/pause only when focus is not on a control. The React Play/Pause/Stop buttons are disabled when they do not apply, so focus drops to `<body>` after a click and Space keeps working; dawcore's transport buttons stay enabled and keep focus (`<daw-play-button>` is disabled while recording, `<daw-record-button>` when its target cannot record; neither follows play state).
- Why: a shortcut's `preventDefault` on the keydown blocks the control's own activation, so without the rule a keyboard user cannot press a focused Mute with Space and Escape cannot close the spectrogram settings modal.
- ARIA-role-only widgets (`role="button"` divs: dnd-kit clip headers and sortable handles, which only have a `PointerSensor`) are deliberately NOT covered; yielding to them would make Space dead on a Tab-focused clip header.
- Covered by core's `keyboard.test.ts` and `e2e/keyboard-focus.spec.ts`.

## The Keys Are Core's, Exact, and the App's Come First

No hook or component of this package writes a key: `usePlaybackShortcuts`, `<KeyboardShortcuts>` and `useAnnotationKeyboardControls` make their shortcuts with core's `bindShortcuts` from `DEFAULT_PLAYBACK_SHORTCUTS`, `DEFAULT_SPLITTING_SHORTCUTS`, `DEFAULT_UNDO_SHORTCUTS` and `DEFAULT_ANNOTATION_SHORTCUTS`, the bindings dawcore's elements use. A new built-in key is added in core, for both editors.

- **A binding is exact about Ctrl, Cmd and Alt (maintainer):** unset means not held, so the built-in S leaves Cmd+S to the browser and to the app. Shift unset matches either state; Space and S name `shiftKey: false`.
- **The app's `additionalShortcuts` are first in the list (maintainer):** the first match runs, so one on a built-in's combination replaces it. `usePlaybackShortcuts` puts them before its playback keys.
- **Remapping is core's too:** `<KeyboardShortcuts>` takes `playbackShortcuts`, `splittingShortcuts`, `undoShortcuts` and `annotationShortcuts` (dawcore's property names and map types) and applies them with `remapBindings` / `remapUndoBindings`; `usePlaybackShortcuts` takes `playbackShortcuts`, `useAnnotationKeyboardControls` takes `shortcuts`.
- **`<KeyboardShortcuts>` has ONE list and one listener, and a key press runs one action (maintainer): the order is dawcore's,** the app's shortcuts, an annotation key that applies, playback, splitting, undo. It calls `usePlaybackShortcuts({ enabled: false })` for the playback handlers and `useAnnotationKeyboardControls({ enabled: false })` for `shortcuts`, the annotation keys that apply now (selection keys with annotations and a change callback; Escape, Enter and the boundary keys with a selection), and installs the list with `useKeyboardShortcuts`. Escape with a selection deselects; the next Escape, with nothing selected, is not in the annotation keys and reaches Stop (dawcore's two-press rule). A new group of keys goes into that list at its place in the order, never into a listener of its own.
- `useAnnotationKeyboardControls` called on its own installs one list: `reservedBindings` first, bound to nothing with `preventDefault: false` (the app's combinations, which the annotation key then neither runs nor prevents), then `shortcuts`.

Covered by core's `keyboard.test.ts` and `shortcuts.test.ts`, `keyboardShortcutModifiers.test.tsx` (real key presses under the provider) and "the app's shortcut on an annotation key" in `annotationParts.test.tsx`.

## Selection Drag Is Followed on the Window

Both roots (`WaveformRoot`, `MediaElementWaveformRoot`) handle only `mousedown` on the click overlay, through `useSelectionDrag` (next section), which `useWaveformFrame` calls for them. Moves and the release come from `useWindowDrag(isSelecting, onMove, onEnd)` (`src/hooks/useWindowDrag.ts`), which listens on `window` while the drag is active, so the selection follows a pointer that has left the waveform and the drag ends wherever the button is released.

- Positions come from `clampedOffsetX(dragElementRef.current, clientX)`: the overlay the press landed on, clamped to its ends. A fast drag past the left edge therefore selects from 0.
- `onEnd(null)` means the drag ended with no release position: a window `blur` (the `mouseup` went to another application), or a move with the primary button no longer held (a lost `mouseup`). End the drag, keep the selection, no seek (during playback: drop the preview).
- Only `e.button === 0` starts a drag: a right-click opens the context menu and its release may never arrive. The window listeners are capture-phase, the callbacks ref is written in a layout effect, and the `user-select` switch is counted across instances (the media-element example has three players).
- Why on the window: a release the overlay does not see leaves `isSelecting` true. The next move over the tracks then extends the selection with no button held, and `ClickOverlay`'s `$isSelecting` z-index (110) stays above the clips (105), so headers and trim handles cannot be grabbed until the next click.
- The hook sets `user-select: none` on the root element for the drag. Do NOT replace that with `preventDefault()` on the mousedown: the press must still take focus off a focused control (Space after clicking the waveform is play/pause, see "Shortcuts Yield to the Focused Control").
- e2e gotcha: a diagonal `page.mouse.move(..., { steps })` out of the tracks changes the selection on the way; leave vertically when the test is about the range.

Covered by `hooks/__tests__/useWindowDrag.test.tsx` and the "outside the tracks" / "past the left edge" tests in `e2e/multi-clip.spec.ts` and `e2e/media-element.spec.ts`.

## The Selection Drag Commits on Release During Playback

`hooks/useSelectionDrag.ts` is the one implementation of the drag, called by `useWaveformFrame` for both roots (`WaveformRoot`, `MediaElementWaveformRoot`). Its doc comment has the full rules; in short (maintainer, 2026-11-12):

- **Stopped:** the selection follows the pointer (press collapses it, each move sets the ordered range, the release leaves it; a click calls the view's `onClickWhileStopped`: `setCurrentTime` in the multitrack view, a collapsed `setSelection` in the MediaElement one).
- **Playing, automatic scroll off:** nothing is committed before the release. Moves publish the range to a `ValueSource` (`SelectionPreviewContext`, internal), which `WaveformSelection` shows in place of the selection; the release calls `setSelection` once (the range, which the provider plays start to end, or open-ended under the multitrack provider with looping on; or, for a range under 0.1 s, collapsed at the PRESS time). A range under 0.1 s is not previewed either.
- **Playing, automatic scroll on:** no range can be drawn: the view scrolls under a still pointer, so the time under it at the release is not the time at the press. Moves are ignored and the release seeks once to the time captured at the press, however far the pointer went. Never recompute a click's time from `getBoundingClientRect()` at the release during playback.

Why: `setSelection` restarts a running play under both providers, so writing it on the press and per move would restart playback under the pointer.

- **The preview is a source, not state, and the automatic-scroll setting is read through a ref.** `<AutomaticScrollFlag flagRef>` (same file) is a child that renders nothing and writes the ref in a layout effect; the shared frame renders it. Calling `useDisplaySettings()` in a root or in the frame would render the root on a toggle for a value it never draws. `visualizationMemoBoundaries.test.tsx` fails for the multitrack root if it does, and `mediaElementViewParts.test.tsx` ("an automatic-scroll toggle does not render the frame") for the MediaElement root. Whatever calls the hook must render the flag and the `<SelectionPreviewContext value>`; `useWaveformFrame` does both.
- **Readers of the selection see the OLD selection during a playing drag** (`SelectionTimeInputs`, `SetLoopRegionButton`; `PlayButton` reads it too but is disabled while playing): only the highlight previews, and only in the view being dragged (the source is per hook call, so a second view under the same provider shows the old selection until the release).
- **When playback stops or ends under the drag** the next move clears the preview and writes the selection live; the release then follows the stopped rules. When the pointer is then less than 0.1 s from the press and no move has come since the stop, the release is a click, and it collapses the selection itself (`wroteSelectionRef`: the press did not, because playback was running; without this an older highlighted range stays selected in the multitrack view and Play plays it).
- **Automatic scroll switched on under a drag that had already drawn a range:** the next move withdraws the preview, and the release seeks to the press.
- **A range drawn while playing whose release comes after playback stopped, with no further move,** becomes the selection, unplayed (the preview stays drawn between the stop and the release).
- **`setSelection`'s restart writes `playbackStartTimeRef` and `audioStartPositionRef`** (multitrack provider), as `play()` does: the release calls `setSelection` alone, and `useEngineRefs()` consumers (the flexible-API example's own time readout) would otherwise keep counting from the replaced play. Any new path that restarts the engine must write both.
- **`onEnd(null)`** (window blur, lost `mouseup`): the preview is dropped and nothing is committed; while stopped the selection stays as the last move left it.
- The multitrack press selects the row under the pointer, also during playback. It does not call `setCurrentTime` itself: while stopped the hook's `setSelection(t, t)` already writes the cursor (refs and state), which is all `setCurrentTime` does.

Tests: `selectionDragDuringPlayback.test.tsx` (the hook under hand-built contexts, 50 px per second; the highlight showing the preview), the drag cases in `mediaElementPlaybackSemantics.test.tsx` and `mediaElementSharedLoop.test.tsx`, and "Pressing and dragging on the tracks during playback" in `e2e/multi-clip.spec.ts` plus the two "during playback" tests in `e2e/media-element.spec.ts`. `probes/pressrelease793.cjs <port> <route> [auto]` prints where playback is at the press, while held, after a drag and after the release.
