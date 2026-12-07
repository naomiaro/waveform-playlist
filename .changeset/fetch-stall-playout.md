---
'@waveform-playlist/playout': major
---

`SoundFontCache.load(url, { signal, stallTimeout })` takes an options object (it took `signal` as its second argument) and fails a SoundFont that stops arriving (#1074): no response, or no new bytes, for `stallTimeout` milliseconds (30000 by default; `Infinity` for no limit) rejects with an `Error` named `'TimeoutError'`, and the font loaded before stays. `SoundFontCache.fromUrl(url, { context, signal, stallTimeout })` passes both on.

- A response that is not ok rejects with `Failed to fetch <url>: <status> <statusText>` (it was `Failed to fetch SoundFont <url>: …`); a file that does not parse still rejects with `Failed to parse SoundFont <url>: …`. Both name the URL without its query string, fragment or credentials.

See the upgrade guide.
