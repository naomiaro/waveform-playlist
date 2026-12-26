---
'@waveform-playlist/ui-components': major
---

A clip is an option of a list, not a button (#1113). `ClipHeader` has no role and no Tab stop; `Clip` takes `option` (`{ label, isSelected, tabIndex }`), which makes its box the focusable `role="option"` and marks the selected one in the new theme key `selectedClipIndicatorColor`. The header's text starts 10 px from the clip's edge (it was 8 px). The library's buttons have an edge in forced colours, and the browser's focus ring 2 px outside their fill, where it shows.
