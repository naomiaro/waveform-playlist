---
'@waveform-playlist/playout': patch
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

React WAV export renders MIDI tracks (#759): a MIDI clip is exported with its track's built-in synth, or with SoundFont samples when a loaded cache is passed through the new `soundFontCache` option. `SoundFontToneTrack` keeps the raw context it was constructed on, so notes created during an offline render stay on the offline context instead of falling silent. `<daw-editor>`'s `exportAudio()` still does not render MIDI clips — it has no MIDI synthesis — and now logs one warning per MIDI track and documents that in its README.
