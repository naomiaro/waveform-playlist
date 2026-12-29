---
'@waveform-playlist/core': minor
---

New `scrollInNearestContainer(element, { block, behavior })`: scrolls an element into view in the nearest container that scrolls and leaves everything around it, the page included, where it is. It also works in a browser that ignores `scrollIntoView({ container: 'nearest' })`, as Firefox does. `scroll-padding` and `scroll-margin` do not count. An element that has the focus is kept on the screen, also when that scrolls the page.
