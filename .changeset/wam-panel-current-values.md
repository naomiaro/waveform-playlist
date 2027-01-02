---
'@waveform-playlist/core': patch
'@dawcore/wam': patch
'@dawcore/components': patch
---

The generic parameter panel of a WAM or Faust plugin without its own GUI opens with the current values of the plugin. Its sliders were back at the default values on each open, while the sound kept the edited ones.
