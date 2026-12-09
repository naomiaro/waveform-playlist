---
'@waveform-playlist/ui-components': patch
---

- The timescale no longer draws a line across its middle. An earlier prerelease added it; the ticks and the bottom border are as before.
- An unpressed track-control button (Mute or Solo, the outline variant) has readable text on hover in every theme. The hover swaps the theme's colours: the text is drawn in `backgroundColor` on a `textColor` fill. Before, the text was white, which on the dark theme's `#e0e0e0` fill was about 1.3:1; it is now 12.6:1 there, and 12.6:1 on the default theme (white on `#333`, as before).
