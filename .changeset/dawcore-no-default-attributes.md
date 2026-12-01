---
'@dawcore/components': patch
---

The elements no longer write their default attribute values onto the page's markup when they connect (#976). The markup is the page's declaration, as for the native form controls.

- `<daw-annotation-track>` no longer writes `box-label="text"` or `name=""`, `<daw-annotation>` no longer writes `start="0"` or `end="0"`, and `<daw-annotation-list>` no longer writes `time-display="time"` when the page gave none. Removing one of these attributes now goes back to its default. Before, it set the property to `null`; on `<daw-annotation>` that was refused with a warning.
- A refused `start`, `end`, `kind` or `time-format` keeps the page's text: `<daw-annotation start="abc">` keeps `start="abc"` and `start` reads 0 (it was rewritten to `start="0"`). An invalid `start-tick` / `end-tick` is still removed when the element connects, as before (#980).
- `<daw-annotation-track>` and `<daw-annotation>` no longer write `style="display: none;"`. Each now has a shadow root with no slot and `:host { display: none }`, so their text is still not drawn and their children stay light-DOM children. A page stylesheet that sets their `display` now takes effect, but draws an empty box.
- `<daw-editor time-format>` is the starting format only, as `<input value>` is. `editor.timeFormat`, `setTimeFormat()` and a pick in `<daw-time-format>` no longer write the attribute; read the live format from `editor.timeFormat` or the `daw-time-format-change` event. An invalid `time-format` warns as before and keeps the page's text; the editor used to write the accepted format back over it. A later change of the attribute still sets the format, also after a pick, and removing it goes back to `'hh:mm:ss.sss'` (it used to warn and keep the format). A stylesheet that selected on the written attribute (`daw-editor[time-format="seconds"]`) no longer matches after a pick.
