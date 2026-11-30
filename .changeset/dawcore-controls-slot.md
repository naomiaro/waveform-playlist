---
'@dawcore/components': patch
---

dawcore: a track's own row in the controls column (`slot="controls"` inside a `<daw-track>`), and track elements that link to the `<daw-track>` they are in (#484).

**New**

- Content marked `slot="controls"` inside a `<daw-track>` replaces that track's strip in the editor's controls column, laid out by the page's CSS: a row of its own, an app component, a menu (`popover`). The row is custom while the track is in the arrangement played, its `<daw-track>` is a direct child of `<daw-editor>` and it has such content; adding the first `slot="controls"` child switches the row to it, removing the last switches it back. A waiting or detached track's content is not drawn (the editor assigns its `<daw-track>` to a hidden slot), and while a handed-in arrangement holds the track's id its row is the strip and the content is not drawn either. A pointerdown or a focus in a custom row selects its track, and the reorder drag moves custom rows like the strip's. The `<daw-track>` in a row is the size container (`container-type: size`), so `@container` rules on the content resolve against it.
- The eight track elements link by nesting: with no `for` and no `trackId` (`''` and `undefined` count as not set), an element links to the nearest `<daw-track>` around it, through shadow roots (an app component's own included), stopping at a `<daw-editor>`. `for`, then `trackId` + `editor`, still come first. A `<daw-track-controls>` placed in the content links its eight elements the same way (give it `height: 100%` and set `reorderable` for the grip and move buttons).
- Warnings: inside a `<daw-track>`, `trackId` without `editor` leaves an element unlinked, with one warning; `editor` without `trackId` links only when it is the `<daw-editor>` that track is in, else the element is unlinked, with one warning naming both editors. They are given after the element's property changes of one task, so `trackId` then `editor` set together never warn. A `<daw-track>` with `slot="controls"` content inside a page element in the editor keeps the strip (its content is drawn below the rows), with one warning: a custom row needs the `<daw-track>` directly inside the editor.
- Each row of the controls column has `part="controls-row"` (the track's height, the 1px border, the background).

**Changed**

- A `<daw-track>` has an open shadow root that draws only its `slot="controls"` content; its children stay light-DOM children (`querySelectorAll('daw-clip')`, `closest('daw-track')`). **Breaking:** any other content inside a `<daw-track>` (text, an element without `slot="controls"`) is no longer drawn; it was drawn below the editor's rows, or where a `<daw-track>` in no editor sat.
- `<daw-editor>` assigns its children to its slots itself. **Breaking:** a `slot` attribute on a direct child of the editor is ignored, and such a child is drawn below the rows (it was not drawn).
