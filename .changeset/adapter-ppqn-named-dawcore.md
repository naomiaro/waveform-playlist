---
'@dawcore/components': patch
---

`<daw-editor>`: when the editor builds its engine and the adapter's `ppqn` replaces a `ppqn` the page set (the attribute or the property), it warns once, naming both: `[dawcore] daw-editor: ppqn 480 replaced by the adapter's ppqn 192, which the engine is built with`. Before, the replacement was silent. The adapter still decides. A page that set no `ppqn`, removed the attribute (which asks for the default), or set the adapter's own value gets no warning, nor does one whose adapter's `setPpqn` takes the page's value.

The adapter's `ppqn` is checked with `@waveform-playlist/core`'s `isValidPpqn`, so it must be a number: a custom adapter whose `ppqn` is a string of digits (`"960"`) is ignored with the warning `[dawcore] the adapter's ppqn 960 is not a whole number from 1 to 2^53 - 1; <daw-editor> keeps …`, and the editor and the engine keep the editor's `ppqn` and its meter. Before, the editor read the string as the number and took it, and the engine, which takes only a number from an adapter, ignored the string with a warning and used the editor's ppqn, the same number. Give the adapter a number.
