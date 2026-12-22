---
'@waveform-playlist/ui-components': patch
'@waveform-playlist/browser': patch
---

On a touch screen, a vertical scroll that starts on a slider (Volume, Pan, the master volume, and any slider made from `BaseSlider`) leaves its value as it was, with no `onChange`, no undo step and no track selected (#1293). The value jumped to where the finger landed. A tap calls `onChange` at the release, a horizontal drag from its first 10 px on; both called it at the landing.

The focus stays on the header of a clip that is moved, and on the grip of a track that is reordered, when the drag is dropped or cancelled (#1256). dnd-kit takes the dragged element out of the document for a moment, and the focus went to `<body>`.
