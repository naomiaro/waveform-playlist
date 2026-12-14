---
'@dawcore/components': patch
---

`<daw-editor>`: a new engine (a fresh adapter on an editor that was disconnected and put back) starts at the cursor the editor shows, not at 0 (#1120). Before, Play with no start time began at 0 and Stop returned to 0, while the cursor showed the old position.
