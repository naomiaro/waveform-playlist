---
'@waveform-playlist/browser': major
---

`loadWaveformData`, `loadPeaksFromWaveformData` and `getWaveformDataMetadata` fail a peaks file that stops arriving (#1074): no response, or no new bytes, for 30 seconds rejects with an `Error` named `'TimeoutError'`. Before, a request that hung left the app's "Loading…" for ever. `WaveformDataLoadOptions` takes `stallTimeout` (milliseconds; `Infinity` for the old wait) beside `signal`.

- A response that is not ok rejects with `Failed to fetch <url>: <status> <statusText>` (it was `Failed to fetch waveform data: <statusText>`, often empty on HTTP/2). The URL is named without its query string, fragment or credentials.
- A network failure or a refused cross-origin request rejects with an `Error` whose message is `Failed to fetch <url>`, not with `fetch`'s bare `TypeError`: a test of `error instanceof TypeError` no longer matches it.
- A JSON peaks file that is not an object (an array, `null`) rejects with an `Error` naming the file.
- A signal passed where the options go (`loadWaveformData(src, signal)`) rejects with a `TypeError` that names the new shape, in each of the three loaders (an object shaped like a signal too, so a signal of another realm is caught).
- `fetch` receives a signal of the loader's own that follows yours, not yours.

See the upgrade guide.
