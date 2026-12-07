---
'@dawcore/midi': patch
---

`parseMidiUrl(url, { flatten, signal, stallTimeout })` takes the signal in its options (it was a third argument) and fails a file that stops arriving (#1074): no response, or no new bytes, for `stallTimeout` milliseconds (30000 by default; `Infinity` for no limit) rejects with an `Error` named `'TimeoutError'`. `ParseMidiUrlOptions` is its options type. `loadMidiTracks` and `MidiLoadOptions` take `stallTimeout` for URL sources. A response that is not ok rejects with `Failed to fetch <url>: <status>`, naming the URL without its query string or credentials (it was `Failed to fetch MIDI file <url>: …`, with the whole URL).
