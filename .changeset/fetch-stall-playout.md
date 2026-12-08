---
'@waveform-playlist/playout': major
---

`SoundFontCache.load(url, { signal, stallTimeout })` takes an options object (it took `signal` as its second argument) and fails a SoundFont that stops arriving (#1074): no response, or no new bytes, for `stallTimeout` milliseconds (30000 by default; `Infinity` for no limit) rejects with an `Error` named `'TimeoutError'`, and the font loaded before stays. `SoundFontCache.fromUrl(url, { context, signal, stallTimeout })` passes both on.

- A response that is not ok rejects with `Failed to fetch <url>: <status> <statusText>` (it was `Failed to fetch SoundFont <url>: …`); a file that does not parse still rejects with `Failed to parse SoundFont <url>: …`. Both name the URL without its query string, fragment or credentials.
- A network failure or a refused cross-origin request rejects with an `Error` whose message is `Failed to fetch <url>`, not with `fetch`'s bare `TypeError`: a test of `error instanceof TypeError` no longer matches it.
- A signal passed where the options go, the old `load(url, signal)` or `fromUrl(url, signal)`, rejects with a `TypeError` that names the new shape (an object shaped like a signal too, so a signal of another realm is caught). `null` options are options not given, in `load` and `fromUrl`.

See the upgrade guide.
