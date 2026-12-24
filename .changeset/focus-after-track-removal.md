---
'@waveform-playlist/core': minor
'@waveform-playlist/browser': minor
'@waveform-playlist/ui-components': patch
'@dawcore/components': patch
---

The keyboard focus is no longer lost when the track that has it is removed, in both editors (part of #1115).

When a track goes while a control in its row has the focus (the Remove button, a button of the app's, an Undo or a Redo, the page removing a `<daw-track>`), the focus moves to the same control of the next track, else of the previous one, else to the timeline. It went to `<body>`, and a keyboard user started again from the top of the page. Controls of the app's own panel or custom row take part: the same control is the one with the same spoken name but for the track's. The arrival selects no track, and a focus elsewhere on the page is left alone.

One press of Enter on `<TrackRemoveButton>`, ui-components' `CloseButton` and `<daw-remove-track-button>` removes one track, however long the key is held.

React's track menu (`TrackMenu`, `<TrackMenuButton />`) gives the focus back to its button when it closes on Escape or after a choice in it. It went to `<body>`. A press outside the menu leaves the focus with what was pressed. An Enter held on the menu button opens the menu once.

New in core: `focusAfterRemoval()`, `createRowFocus()` with its type `RowFocus`, and `ignoreHeldEnter()`.

The peer range of `@dawcore/components` on `@waveform-playlist/core` is now `>=15.0.0-next.27 <16.0.0-0`, the first core with them.
