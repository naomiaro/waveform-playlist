---
'@waveform-playlist/ui-components': patch
---

In forced colours a pressed track-control `Button` (Mute, Solo: `aria-pressed="true"`) is drawn in core's `FORCED_SYSTEM_COLORS.pressedFill` with its word in `pressedText`, also under the pointer (#493). Before, the browser painted it in the same button colours as an unpressed one, so the state could not be seen.
