---
'@dawcore/components': patch
'@dawcore/wam': patch
---

On a touch screen, a vertical scroll that starts on a slider (`<daw-volume-slider>`, `<daw-pan-slider>`, a parameter panel's of `@dawcore/wam`) leaves its value as it was, with no undo step and no track selected, as in the React editor (#1293). The value jumped to where the finger landed. A tap sets the value at the release, a horizontal drag from its first 10 px on; both set it at the landing.

`@dawcore/components` needs `@waveform-playlist/core` 15.0.0-next.19 for it (its peer range is `>=15.0.0-next.19 <16.0.0-0`).
