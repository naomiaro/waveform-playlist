---
'@waveform-playlist/engine': patch
---

The arrangement's and the engine's number errors name a refused value with core's `shownValue` (#1156): `arrangement.reorderTrack('a', '0')` throws `toIndex must be an integer, got the string "0"` (was `got 0`, which read as a valid index being refused), `engine.setTempo('120')` `got the string "120"`, an object `got a value of type object` (was `[object Object]`). `new EditorEngine({ ppqn: '960' })` warns `ppqn the string "960" is not a whole number` (was `ppqn 960`), and the adapter's ppqn the same way. `setTrackPanLaw(id, 'Stereo')` throws `got the string "Stereo"` (was `got "Stereo"`). The same for `addTrack`'s index, the fades, the pan and a loading clip's numbers (`got the string "soon"`, was `got soon`). Which values are refused, and the error classes, are unchanged. The peer range on `@waveform-playlist/core` starts at 14.0.0-next.15, the first version with `shownValue`.
