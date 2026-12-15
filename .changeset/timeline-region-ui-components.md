---
'@waveform-playlist/ui-components': minor
---

`WaveformFrame`'s scroll area (the element with `data-scroll-container`) is now a `role="region"` named by the new `timelineLabel` prop (default `Timeline`, core's `DEFAULT_TIMELINE_LABEL`; an empty or blank text keeps it), and a Tab stop while its content is wider than it: `tabindex="0"`, and `tabindex="-1"` while everything fits, measured when the frame mounts, when `tracksWidth` changes and when the area or its content is resized (#1122). A keyboard user can Tab to it and scroll it with the arrow keys in every browser; before, Chromium stopped on it only while it held nothing focusable, Firefox while it overflowed, WebKit never. The browser draws its own focus ring on it. A region is a landmark: a page with several frames gives each its own `timelineLabel`.
