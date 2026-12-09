---
'@waveform-playlist/ui-components': major
---

A `Clip` drawn with `isPlaceholder` (its audio is still loading) dims its body, the channels, by the theme key `placeholderClipOpacity`, and its header keeps full opacity (#1110). Before, the whole clip container was dimmed, header included, and the clip's name fell to about 2.5:1 in the light theme, under the 4.5:1 WCAG 1.4.3 asks for text. The clip container no longer has an `opacity` of its own.

Default colours that were under WCAG AA contrast are darker (#1110): the light theme's `buttonBackground` is `#0070e0` (white text 4.8:1, was `#0091ff` at 3.2:1), `buttonBorder` and `buttonHoverBackground` `#005bb5`, `sliderThumbColor` `#946800` (3:1 against the track and the track-control backgrounds, was `#daa520`), and `inputPlaceholder` `#767676` (light) and `#999` (dark), 4.5:1 on the input. A pressed Solo button (`TrackControls`' `Button`, `info` variant) is `#128293`, hover `#0f6f7f` (white text 4.5:1, the fill 3:1 on both themes' surface; was `#17a2b8`). `BaseSelect` draws its arrow in the theme's `inputText` (a fixed `#666` before, 2.4:1 on the dark input). `SegmentedVUMeter`'s labels default to the theme's `textColorMuted`, and to `#666` with no theme (a fixed `#888` before, 3.5:1 on white); `labelColor` still wins. `BaseControlButton`'s fallbacks with no theme colour are `#0070e0` and `#005bb5`.
