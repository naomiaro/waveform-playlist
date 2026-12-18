---
'@waveform-playlist/core': major
'@waveform-playlist/browser': major
'@dawcore/components': patch
---

The WAV export has two channels by default in both editors, also when every track is mono, and one only when `channels: 1` asks for it (#942).

- `useExportWav().exportWav()` takes `channels?: 1 | 2` (default 2) and `<ExportWavButton>` a `channels` prop, for the mix and for one track. Before, the React export wrote one channel when every audible track was mono, which mixed the two sides together: the built-in Tremolo, which moves the sides in opposite directions, came out as a fixed gain on a centred track, and a panned track lost its place. The file of an all-mono project is now twice as large, and a panned mono track has the level of live playback on each side. `channels: 1` writes the file it had.
- `<daw-editor>`'s `exportAudio()` already rendered two channels by default. A `channels` that is not 1 or 2 is now refused with a `TypeError`, as in React: before, `3` rendered a third, silent channel, the strings `'1'` and `'2'` (a `select.value`) were read as 1 and 2, and 0 was refused by the browser. `null` is not given, as before. The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.10 <16.0.0-0`, the first core with `exportChannelCount`.
- core: new `exportChannelCount(given)`, `DEFAULT_EXPORT_CHANNELS` (2) and the type `ExportChannels` (`1 | 2`). `trackChannelCount` and its type `TrackChannelSource`, which only the React export's old rule read, are removed.
