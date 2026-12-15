---
'@waveform-playlist/ui-components': patch
---

In forced colours a pressed track-control `Button` (Mute, Solo: `aria-pressed="true"`) is drawn in core's `FORCED_SYSTEM_COLORS.pressedFill` with its word in `pressedText`, also under the pointer, and a keyboard focus on it draws a 2 px `focusRing` (`Highlight`) outline 2 px outside the fill (#493). Before, the browser painted it in the same button colours as an unpressed one, so the state could not be seen.
