---
'@dawcore/react': patch
---

The part of a spectrogram on screen is drawn first while a clip's left edge is dragged far. Before, the order was that of the clip's place before the drag, so part of what came into view stayed blank until parts off screen had been drawn.
