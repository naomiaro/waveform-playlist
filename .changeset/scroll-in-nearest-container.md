---
'@waveform-playlist/core': minor
---

New `scrollInNearestContainer(element, { block, behavior })`: scrolls an element into view in the nearest container that scrolls and leaves everything around it, the page included, where it is. It is `scrollIntoView({ container: 'nearest' })` for every browser; Firefox ignores that option.
