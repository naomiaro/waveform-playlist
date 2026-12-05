---
'@waveform-playlist/ui-components': major
---

New `stopUnavailableClicks`, a callback ref for a button that uses `aria-disabled` (#726): while `aria-disabled="true"`, a click stops at the button, so neither its `onClick` nor a page's listener on a parent runs, as with a native disabled button (a listener a parent added for the capture phase still sees it). The base buttons, the track control button and the reorder rail style `[aria-disabled='true']` as they style `:disabled`, and the reorder rail's move buttons use `aria-disabled` at the ends instead of `disabled`. The track control button's hover colours leave an `aria-disabled` button alone.
