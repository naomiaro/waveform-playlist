---
'@dawcore/react': patch
---

The parts of spectrograms on screen are drawn first: those of every track before anything off screen, and in the right order while a clip's left edge is dragged far. Before, the tracks were drawn one after the other with their parts off screen, and a trimmed clip was ordered by its place before the drag, so part of what came into view stayed blank until parts off screen had been drawn. A clip moved or scrolled onto the screen while others are drawn is next, and a computation for a part off screen is stopped for it.
