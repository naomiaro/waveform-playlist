---
'@waveform-playlist/core': minor
---

New export `followSliderTouch(input, press)` with `SLIDER_TOUCH_ACTION` (`'pan-y pinch-zoom'`), for a horizontal range input under a finger (#1293): called at each `pointerdown`, it lets a scroll that starts on the input leave its value as it was, with no `input` event for its listeners. A browser sets the value where the finger lands, before it knows that the finger scrolls, and `touch-action` alone does not change that. A tap sets the value at the release, a horizontal drag from its first 10 px on.

New export `holdFocus(doc, isMoved)`: keeps the focus through a move of its element in the DOM (#1256).

A gesture of `createMixerGesture()` also ends when the pointer that pressed the input lifts. WebKit gives a tap on a range input no `change` (run in Playwright's WebKit), so two taps, or a tap and an arrow key, were one undo step there.
