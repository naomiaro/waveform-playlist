---
'@waveform-playlist/core': minor
---

One fetch with a stall limit for every file the library reads (#1074): `fetchArrayBuffer(url, { signal, stallTimeout })` reads a whole body and fails with an `Error` named `'TimeoutError'` when no response, or no new bytes, arrived for `stallTimeout` milliseconds (`DEFAULT_STALL_TIMEOUT`, 30000; `Infinity` for no limit). A download that keeps arriving is never cut off. An abort of `signal` rejects with its reason, a response that is not ok with `Failed to fetch <url>: <status> <statusText>` (the status alone when the text is empty, as on HTTP/2), a network failure with `Failed to fetch <url>`. Messages name the URL without its query string, fragment, user name and password.

- `fetchPeaksFile(src, options)` fetches a pre-computed peaks file through it: a `.dat` (by the URL's path, any case) as an `ArrayBuffer`, anything else as JSON, which must be an object. `PeaksFileData` is its result type.
- `probeRangeSupport(url, fetchImpl, { stallTimeout })` answers `'unknown'` when no response has started within `stallTimeout` (30 seconds by default) and aborts the request; it waited for ever. `ProbeRangeSupportOptions` is new.
- The pieces the loaders share are exported for packages built on core: `FetchArrayBufferOptions`, `sourceLabel(src)` (what a message calls a source), `isTimeLimit`, `assertTimeLimit`, `timeoutError` and `followSignal`.
