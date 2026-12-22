import { isPositiveFinite } from './positiveFinite';
import { shownValue } from './shownValue';

/**
 * How long an export is: to the end of the content, then on for as long as an
 * effect (a reverb, a delay) still sounds. Both editors' exports use it.
 *
 * An offline context has a fixed length, and an effect does not say how long
 * it rings. So an export with an effect renders the longest tail
 * (`exportRenderFrames`), the end is found in what came out
 * (`exportEndFrame`), and the rest is cut off (`cutExport`). An export
 * without effects, or with a duration the caller gives (`exportDuration`),
 * needs none of this: it renders exactly that.
 */

/**
 * The level, 2^-15 (about -90 dBFS), at or under which an export counts as
 * quiet: one step of a 16-bit file. Cutting there leaves at most one such
 * step, so a tail that ends by itself needs no fade.
 */
export const EXPORT_QUIET_LEVEL = 2 ** -15;

/**
 * The longest tail, in seconds. After a sound at full scale, a delay of half a
 * second with 90% feedback takes about 49 s to become quiet, one of a second
 * with 80% about 47 s. An effect that never does (a reverb that holds its
 * sound) ends here.
 */
export const MAX_EXPORT_TAIL_SECONDS = 60;

/**
 * The fade, in seconds, at an end cut while the output still sounds: long
 * enough that the cut does not click, short enough not to be heard as a fade.
 */
export const EXPORT_CUT_FADE_SECONDS = 0.01;

const cutFadeFrames = (sampleRate: number): number =>
  Math.round(EXPORT_CUT_FADE_SECONDS * sampleRate);

/**
 * The length in seconds a caller asks an export for: `given` when it is a
 * finite number above 0, `undefined` when it is not given (`undefined` or
 * `null`). Anything else throws a `TypeError`, a numeric string included. An
 * export of a given duration is that long exactly: no tail is looked for, and
 * a clip or a tail it cuts off is not faded.
 */
export function exportDuration(given: unknown): number | undefined {
  if (given === undefined || given === null) return undefined;
  if (isPositiveFinite(given)) return given;
  throw new TypeError(
    '[waveform-playlist] export: duration must be a finite number of seconds above 0, got ' +
      shownValue(given)
  );
}

/**
 * The tracks of `tracks` whose sound can ring on after the content: those that
 * play something, through an effect of their own or of the master. An effect
 * with nothing to play into it rings on nothing, so it adds no tail, also when
 * it makes a sound by itself: that would have no end to look for.
 */
export function exportTracksWithTail<
  T extends { readonly plays: boolean; readonly hasEffect: boolean },
>(tracks: readonly T[], masterHasEffect: boolean): T[] {
  return tracks.filter(({ plays, hasEffect }) => plays && (hasEffect || masterHasEffect));
}

/**
 * Whether a sample of a channel sounds: it is more than `EXPORT_QUIET_LEVEL`
 * away from 0, and from the level the channel ends on. A waveshaper can leave a
 * constant offset, which is not heard and must be neither a tail that never
 * ends nor an end that needs a fade.
 */
function soundTest(data: Float32Array): (sample: number) => boolean {
  const settled = data[data.length - 1];
  return (sample) =>
    Math.abs(sample) > EXPORT_QUIET_LEVEL && Math.abs(sample - settled) > EXPORT_QUIET_LEVEL;
}

/**
 * Frames to render when `frames` of them are kept: a little past the end, so
 * that `cutExport` sees whether the output still sounds there.
 */
export function exportFramesPast(frames: number, sampleRate: number): number {
  return frames + cutFadeFrames(sampleRate);
}

/** Frames to render for content of `contentFrames` with effects that may ring on after it. */
export function exportRenderFrames(contentFrames: number, sampleRate: number): number {
  return exportFramesPast(
    contentFrames + Math.round(MAX_EXPORT_TAIL_SECONDS * sampleRate),
    sampleRate
  );
}

/**
 * The frame an export of `contentFrames` ends at: after the last sample that
 * still sounds (`soundTest`), never before the end of the content and at most
 * `MAX_EXPORT_TAIL_SECONDS` after it. It is read from the end backwards, so
 * silence between two echoes does not end the tail.
 */
export function exportEndFrame(rendered: AudioBuffer, contentFrames: number): number {
  let end = contentFrames;
  for (let channel = 0; channel < rendered.numberOfChannels; channel++) {
    const data = rendered.getChannelData(channel);
    const sounds = soundTest(data);
    // Back to the last sample that sounds, or to the end found so far.
    let last = data.length - 1;
    while (last >= end && !sounds(data[last])) last--;
    end = last + 1;
  }
  const longest = contentFrames + Math.round(MAX_EXPORT_TAIL_SECONDS * rendered.sampleRate);
  return Math.min(end, longest);
}

/**
 * The first `endFrame` frames of `rendered`, as a new buffer (`rendered`
 * itself when it is no longer than that). When the output still sounds after
 * `endFrame`, the last `EXPORT_CUT_FADE_SECONDS` before it are faded out.
 */
export function cutExport(rendered: AudioBuffer, endFrame: number): AudioBuffer {
  if (rendered.length <= endFrame) return rendered;
  const { numberOfChannels, sampleRate } = rendered;
  const channels = Array.from({ length: numberOfChannels }, (_, channel) =>
    rendered.getChannelData(channel)
  );
  const cut = new AudioBuffer({ numberOfChannels, sampleRate, length: endFrame });
  channels.forEach((data, channel) => cut.copyToChannel(data.subarray(0, endFrame), channel));

  const fadeFrames = Math.min(cutFadeFrames(sampleRate), endFrame);
  const stillSounds = channels.some((data) =>
    data.subarray(endFrame, endFrame + fadeFrames).some(soundTest(data))
  );
  if (stillSounds) {
    for (let channel = 0; channel < numberOfChannels; channel++) {
      const data = cut.getChannelData(channel);
      for (let left = 0; left < fadeFrames; left++) {
        data[endFrame - 1 - left] *= left / fadeFrames;
      }
    }
  }
  return cut;
}
