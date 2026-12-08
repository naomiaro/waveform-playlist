---
'@dawcore/components': patch
---

`<daw-editor>` yields a macrotask before fetching pre-computed peaks and caps concurrent `.dat`/`.json` peaks fetches to `MAX_CONCURRENT_PEAKS_FETCHES` (2), keeping HTTP/1.1 connection slots available for audio fetches when peaks requests stall (#1151).
