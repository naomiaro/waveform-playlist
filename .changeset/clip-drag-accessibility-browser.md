---
'@waveform-playlist/browser': patch
---

`ClipInteractionProvider` and `<WaveformAnnotationBoxes>` leave dnd-kit's `Accessibility` plugin out of their drag providers (#1112). No sensor drags with the keyboard, and the plugin told a screen reader to press Space and use the arrow keys on every clip header, trim handle and track reorder grip, made each a toggle button (`aria-pressed`), set the deprecated `aria-grabbed`, and announced each pointer drag in English with internal ids ("Picked up draggable item clip/…"). The parts write their own attributes (ui-components' `ClipHeader` and `ClipBoundary`; the annotation edge handles already did): the reorder grip is a native button named "Drag to reorder track …", with no role description; its keyboard way is the Move up and Move down buttons.

A press on a clip selects its track unless it starts on the draggable header or a trim handle, as documented: the check went by dnd-kit's attributes, which also marked every clip container, so a press on a clip header that does not drag (clip interaction off) did not select the track. It does now.
