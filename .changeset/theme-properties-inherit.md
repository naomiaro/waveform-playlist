---
'@dawcore/components': patch
---

`<daw-editor>` no longer declares its eleven base colours on its own host (`--daw-wave-color`, `--daw-playhead-color`, `--daw-background`, `--daw-track-background`, `--daw-ruler-color`, `--daw-ruler-background`, `--daw-controls-background`, `--daw-controls-text`, `--daw-selection-color`, `--daw-clip-header-background`, `--daw-clip-header-text`): it only reads them, with the same defaults as fallbacks, as every other `--daw-*` property. A value a page sets on an ancestor of the editor (`:root`, a wrapper, a theme class on `<body>`) now reaches the editor, where it was ignored; a value on `<daw-editor>` itself applies as before and wins over an ancestor's. `getComputedStyle(editor).getPropertyValue()` of one of them returns an empty string when the page sets none (it returned the default). See "The editor's base colours can be set on an ancestor" in the README's Upgrading section.
