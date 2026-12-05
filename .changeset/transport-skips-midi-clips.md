---
'@dawcore/transport': patch
---

**A MIDI clip is not played as audio.** The clip player skips a clip with `midiNotes`, also when it carries an `audioBuffer`. Before, a MIDI clip carrying a buffer played that buffer as audio, while the Tone.js adapter played its notes. The arrangement now refuses such a clip (`@waveform-playlist/engine`), so this changes what a transport, or a `NativePlayoutAdapter`, plays when it is given tracks without the arrangement (`transport.setTracks(...)`, `adapter.setTracks(...)`). To play a rendered MIDI part as audio, put its buffer in an audio clip on an audio track.
