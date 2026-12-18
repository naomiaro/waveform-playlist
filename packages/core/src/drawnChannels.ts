/** What decides how many channels a clip is drawn with. */
export interface DrawnChannels {
  /** The view draws every clip mono. */
  readonly mono: boolean;
  /** The channels of the clip's decoded audio, when it is there. */
  readonly audioChannels?: number;
  /** The channels of the clip's own peaks (its peaks file), when it has any. */
  readonly peaksChannels?: number;
}

/**
 * How many channels a clip is drawn with, its waveform and its spectrogram, at
 * every zoom and before its audio or its peaks are there: one when the view is
 * mono, or when its audio or its own peaks have one; else its audio's, else
 * its own peaks'; one when neither is known. A drawing that follows only what
 * it is made from changes the height of the track where the source changes (a
 * mono peaks file of stereo audio, and the audio's own peaks at a finer zoom).
 * A file and audio with different counts above one are not evened out.
 */
export function drawnChannelCount(channels: DrawnChannels): number {
  const { mono, audioChannels, peaksChannels } = channels;
  if (mono || audioChannels === 1 || peaksChannels === 1) return 1;
  return audioChannels ?? peaksChannels ?? 1;
}
