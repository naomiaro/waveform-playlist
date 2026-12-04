---
'@waveform-playlist/engine': patch
---

The default loader (`defaultLoadSource`) holds a fetched file once while its body is read. When the response declares its length (`Content-Length`, digits only, above 0) and its body can fill a buffer it is given (a byte stream), the body is read straight into one buffer of that length, which is then decoded. Before, every chunk was kept and then copied into a new buffer, so the file was held twice when the body ended.

What this changes is the read, not the decode. In a throwaway probe (Chrome 158, Firefox 158 and Safari 27; a 256 MB body; the decode replaced by a stub) the memory of the page's process rose by about 260 to 280 MB while the body was read, against about 510 to 540 MB before. With a real decode of a 256 MB WAV the peak of the whole load is the decode's: in Chrome it was about 1460 to 1560 MB against 1720 to 1780 MB before, and in Firefox and Safari the probe showed no clear difference (about 1390 to 1460 MB and 2370 to 2620 MB, before and after alike). The readings are process memory, which includes what the browser had not yet freed.

The declared length is only a first guess: a body that turns out shorter or longer (a response with `Content-Encoding` declares its encoded length) is returned whole, as before. A response without such a `Content-Length`, or whose body is not a byte stream, is read by chunks as before. Each read that brings data still counts as progress for `sourceStallTimeout`.
