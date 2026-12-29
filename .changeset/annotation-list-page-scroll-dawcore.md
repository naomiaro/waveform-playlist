---
'@dawcore/components': patch
---

`<daw-annotation-list>` scrolls itself to the selected or playing row and leaves the page where it is, unless the row has the focus and would be out of the window. Before, the page scrolled too, in every browser. See "`<daw-annotation-list>` scrolls itself and not the page" in the README's "Upgrading". Needs `@waveform-playlist/core` 15.
