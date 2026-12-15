---
'@dawcore/components': patch
---

An unavailable control keeps its full focus ring (#1108). A button or slider that cannot act for now carries `aria-disabled="true"` and keeps focus, but its `opacity` (0.3 or 0.4) faded the browser's focus ring with it. The transport buttons, the track buttons (`<daw-mute-button>`, `<daw-solo-button>`), `<daw-remove-track-button>`, `<daw-move-track-button>` and `<daw-track-grip>` are now dimmed through their colours (the same shares as before), and the volume and pan sliders through their track and thumb; in forced colours an unavailable button's text and border are `GrayText`. The remove button and the grip, in the muted text colour at rest, show the full text colour on hover and on keyboard focus. Content a page slots into one of these buttons (an `<img>`, an SVG) is dimmed by an opacity of its own (`::slotted(*)`, at the same share) while the button is unavailable, so the button's ring and border keep full strength; it takes the button's full text colour, so content in `currentColor` is not dimmed twice, and a page's own rule for it wins. In forced colours `GrayText` is the dimming, and slotted content keeps an opacity of 1. A pressed Mute or Solo draws the browser's ring 2 px outside its fill, as React's do (core's `PRESSED_FOCUS_RING_OFFSET`). A transport button's hover dims its colour instead of its opacity, which faded a focused button's ring under the pointer. The track buttons' share is core's `UNAVAILABLE_TRACK_BUTTON_SHARE` (30 %, as before).

In forced colours a focused `<daw-volume-slider>` or `<daw-pan-slider>` is ringed in `Highlight` (core's `FORCED_SYSTEM_COLORS.focusRing`), as React's sliders are: the slider opts out of forced colours, which kept the browser's ring in its own colour.

The annotation boxes show the browser's own focus ring, inside their border, as in the React lane: the ring was drawn in `--daw-annotation-text-color`, which no longer colours it.

The peer range on `@waveform-playlist/core` is now `>=14.1.0-next.2 <15.0.0-0 || >=15.0.0-0 <16.0.0-0`: the track buttons read `UNAVAILABLE_TRACK_BUTTON_SHARE` and `PRESSED_FOCUS_RING_OFFSET`, which 14.1.0-next.1 does not have.
