---
'@dawcore/components': patch
---

`<daw-annotation-list>` scrolls itself to the selected or playing row and leaves the page where it is. Only a newly selected row that has the focus and is partly or wholly out of the window brings the page along. Before, the page scrolled too, in every browser. See "`<daw-annotation-list>` scrolls itself and not the page" in the README's "Upgrading". Needs `@waveform-playlist/core` 15.
