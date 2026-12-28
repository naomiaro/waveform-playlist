---
'@dawcore/components': patch
---

A clip element moved into a new `<daw-track>` is no longer lost when an earlier clip of that track has no `duration` and names a file that is loaded already. The earlier clip took its full length before the moved clip arrived, and when it reached that clip, the new track refused it after the old track had let it go. Now the earlier clip is cut where the moved one starts, as it is when its file loads later, and one Undo puts the clip back.

An earlier clip whose `offset` is past the end of such a file is reported with one `daw-clip-error`, not two.
