---
'@waveform-playlist/ui-components': minor
---

`WaveformFrame`'s scroll area (the element with `data-scroll-container`) is now a `role="region"` named by the new `timelineLabel` prop (default `Timeline`, core's `DEFAULT_TIMELINE_LABEL`; an empty or blank text keeps it), and a Tab stop while its content is wider than it: `tabindex="0"`, and `tabindex="-1"` while everything fits, measured when the frame mounts, when `tracksWidth` changes and when the area or its content is resized (#1122). Only the width counts: the area does not scroll vertically. Tab reaches it in every browser; the arrow keys scroll it, checked in Chromium and Firefox. In Chromium (when the timeline holds focusable content, such as clip headers or annotation boxes) and in WebKit (in our runs) it is one more Tab stop; Firefox already stopped on an overflowing area. The browser draws its own focus ring on it. A region is a landmark: a page with several frames gives each its own `timelineLabel`.
