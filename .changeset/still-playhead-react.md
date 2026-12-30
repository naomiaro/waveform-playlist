---
'@waveform-playlist/browser': patch
'@waveform-playlist/ui-components': patch
---

With automatic scroll the playhead stands still in the middle of the view. On a dense screen it moved off the middle and back by up to a pixel, several times a second when zoomed out, which looked like shaking. The timeline also moves in steps of a screen pixel there, no longer of a CSS pixel. A `position: sticky` element of your own inside the timeline needs the attribute `data-scroll-pinned` to stay in place.
