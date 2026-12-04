---
'@waveform-playlist/engine': patch
---

The default loader (`defaultLoadSource`) holds a fetched file once while it downloads, where the browser allows it. When the response declares its length (`Content-Length`) and its body can fill a buffer it is given (a byte stream), the body is read straight into one buffer of that length, which is then decoded. Before, every chunk was kept and then copied into a new buffer, so the file was held twice when the download ended.

In a throwaway probe (headless Chromium and WebKit, a 256 MB body) the memory of the browser's processes rose by about 300 MB during the load, against about 550 MB before; in Firefox the same probe showed no clear difference. The readings are process memory, which includes what the browser had not yet freed. `response.arrayBuffer()`, which the loader used before it timed stalled downloads, read about 530 MB in Chromium in that probe.

The declared length is only a first guess: a body that turns out shorter or longer (a response with `Content-Encoding` declares its encoded length) is returned whole, as before. A response without a usable `Content-Length`, or whose body is not a byte stream, is read by chunks as before. Each read still counts as progress for `sourceStallTimeout`.
