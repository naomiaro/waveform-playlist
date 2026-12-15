---
'@dawcore/components': patch
---

`<daw-editor>`'s scroll area is now a `role="region"` named by the new `timeline-label` attribute (`timelineLabel` property; `Timeline` when it is empty, blank, removed or not a string), and a Tab stop while its content overflows it: `tabindex="0"`, `-1` while everything fits (core's `timelineTabIndex`, the same rule as React's `WaveformFrame`; #1122). A keyboard user can Tab to it and scroll it with the arrow keys in every browser; with annotation boxes in the timeline it is one more Tab stop, before them. A page with two editors gives each its own `timeline-label`. The peer range on `@waveform-playlist/core` is now `>=14.1.0-next.0 <15.0.0-0 || >=15.0.0-0 <16.0.0-0`: dawcore imports `timelineLabel` and `timelineTabIndex`, which core 14.0.0 does not have. See the README's "Upgrading".
