---
'@dawcore/components': patch
---

`<daw-editor>`: once the editor has built its engine, a `ppqn` set from the page (the attribute or the property) that differs from the engine's is ignored with a warning, `[dawcore] daw-editor: ppqn 960 ignored: the engine was built with ppqn 192 and keeps it` (#1146). The engine takes the `ppqn` of the adapter it is built with, when that one is valid, and cannot change it; before, such a set changed the editor's own value only, with no warning, and the editor converted the tick-based annotations to seconds and drew the ruler, the grid and the beats-mode scale at a ppqn the engine and the adapter did not count in. `editor.ppqn` now keeps reading the engine's ppqn, and the attribute keeps the page's text, as for any refused number. Removing the attribute asks for 960 and is ignored the same way. A value equal to the engine's is taken without a warning, and before the engine is built, or after the editor has left the document (which disposes it), a `ppqn` is taken as before.

The `ppqn` attribute and property are checked with `@waveform-playlist/core`'s `isValidPpqn`, the one ppqn rule (the same numbers are taken as before), so the peer range on `@waveform-playlist/core` starts at 14.0.0-next.3, the first version with it.
