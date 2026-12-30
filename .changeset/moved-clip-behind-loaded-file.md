---
'@dawcore/components': patch
---

A clip element moved into a new `<daw-track>` is no longer lost when an earlier clip of that track has no `duration` and names a file that is loaded already. The earlier clip took its full length before the moved clip arrived, and when it reached that clip, the new track refused it after the old track had let it go. Now the earlier clip is cut where the moved one starts, as it is when its file loads later, and one Undo puts the clip back.

What a page changes in a `daw-clip-ready` or `daw-track-ready` listener of that new track is kept: a clip added to it or cut in two, a clip removed or moved on the old track. When such a change leaves no room for the moved clip, or takes the new track out through the arrangement, the clip stays on its old track and is reported with `daw-clip-error`; before, it could end on neither track, or the page's clip was dropped.

A clip element that a track refused can be moved there again once there is room, by way of its old track. The second move did nothing.

An earlier clip whose `offset` is past the end of such a file is reported with one `daw-clip-error`, not two.
