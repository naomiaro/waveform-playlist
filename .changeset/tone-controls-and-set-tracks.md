---
'@waveform-playlist/playout': patch
---

With the Tone.js adapter a mute or a fader is heard when it is moved, and `setTracks()` leaves no gap in a track without effects, as with the native transport.

- A mute that was lifted within 0.1 s was followed by a second silence of the same length, and so was the muting of the others by a short solo. The value was written twice: at once, and again by Tone.js 0.1 s later.
- A track's volume and the master volume act at once. They acted 0.1 s later. A track whose volume was set down in the same step as its mute was lifted was heard at its old volume for that long.
- `setTracks()` during a play (an app's `arrangement.setTracks()`, or several changes in one listener run) exchanges every audio track at one time, 20 to 35 ms ahead. It silenced all tracks, built them again and started them "now": a few milliseconds were silent, more on a busy page, and tracks could be apart until they ended. Edits of any kind that follow each other faster than that leave no silence either. A track with effects of its own is silent for that time, and with a `setTracks()` at each frame until they end: `updateTrack()` leaves it sounding. Of a MIDI track, a note that sounds is struck again, as before.
- A clip that could not be started in time, because the page was busy for longer than 0.1 s, starts as far in as it is late and is in step with the other tracks. It started from its beginning and was that much behind until it ended. One that is over by then is left out.
