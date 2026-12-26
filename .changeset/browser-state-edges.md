---
'@waveform-playlist/browser': patch
'@waveform-playlist/engine': patch
'@dawcore/components': patch
---

Fixes two remaining state edges from #1039:

- A selected track id that never named a track is no longer cleared by an update, removal, or restore of another track, and after `setTracks()` drops the selected track an update or removal of another track keeps it until it returns (in `EditorEngine`, `WebAudioProvider`, and `<daw-editor>`).
- `createToneEffectInstance()` defers starting the LFO of chorus, tremolo, auto panner, and auto filter until a suspended live `AudioContext` transitions to `running`, avoiding Tone's suspended-context warning before the first user action.
