---
'@waveform-playlist/core': minor
---

New `scrollInNearestContainer(element, { block, behavior, keepFocusInView })`: scrolls an element into view in the nearest container that scrolls and leaves everything around it, the page included, where it is. It also works in a browser that ignores `scrollIntoView({ container: 'nearest' })`, as Firefox does. `scroll-padding` and `scroll-margin` count only in the scroll that `keepFocusInView` adds. With `keepFocusInView` an element that has or holds the focus is kept in the window, also when that scrolls the page.
