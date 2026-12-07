---
'@dawcore/wam': patch
---

`fetchWamLibrary` and `fetchWamDescriptor` take `signal` and `stallTimeout` (#1074). The default fetch fails a manifest or descriptor that receives no data for `stallTimeout` milliseconds (30000 by default; `Infinity` for no limit): `fetchWamLibrary` rejects with the `Error` named `'TimeoutError'`, `fetchWamDescriptor` gives `null` as for any descriptor it cannot read. An abort of `signal` rejects with its reason, also when it lands while the response of a `fetchFn` reads its body; neither is wrapped in a message of the library. When a signal was given, a `fetchFn` of the app receives `{ signal }` as its second argument (`WamManifestFetch`); it is not timed. A `stallTimeout` that is not a number above 0 rejects both calls, with a `fetchFn` too (`TypeError`, or `RangeError` for 0 or less), and so does a signal passed where the options go (`fetchWamLibrary(url, signal)`: a `TypeError` that names the new shape). Loading the plugin's module (`import()` of its URL) has no time limit: the import is not timed and cannot be cancelled. `@dawcore/wam` depends on `@waveform-playlist/core`.

`fetchWamLibrary`'s messages name the manifest without its query string, fragment, user name and password, and a response that is not ok reads as core's fetch does, with any `fetchFn`:

- Before: `[waveform-playlist] fetchWamLibrary: manifest request for "<url>" failed with HTTP 404 Not Found`
- After: `[waveform-playlist] fetchWamLibrary: Failed to fetch <url>: 404 Not Found` (the status alone when the status text is empty, as on HTTP/2)

A network failure of the default fetch reads `[waveform-playlist] fetchWamLibrary: Failed to fetch <url>`.
