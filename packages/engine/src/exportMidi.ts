import {
  clipKind,
  panMatrix,
  shownValue,
  trackKind,
  type PlayoutTrack,
  type TrackId,
} from '@waveform-playlist/core';
import type { MidiRender, MidiRenderWindow, PlayoutAdapter } from './types';

/** The MIDI tracks of an export, ready to be rendered. */
export interface ExportMidi {
  /**
   * When the last note of each track has faded out, in seconds on the timeline.
   * A track without notes is not in it, nor is any when the adapter renders no MIDI.
   */
  readonly endTimes: ReadonlyMap<TrackId, number>;
  /** The latest of them; 0 with none. */
  readonly endTime: number;
  /** Why no MIDI can be rendered, or `null` when it can. */
  readonly refusal: string | null;
  /**
   * The given tracks in the window, mixed to stereo over `frames` frames from its
   * start. `null` when none of them sounds. One track is rendered at a time and
   * let go once it is added, so the memory does not grow with their number.
   *
   * `applyEffects` puts a track's notes through its effects, before volume and
   * pan, and returns as many frames as the mix has, since an effect can ring on.
   * It gets `null` for a track with no notes in the window. A track without
   * effects has none.
   */
  readonly mix: (
    tracks: ReadonlyArray<{
      readonly id: TrackId;
      readonly volume: number;
      readonly pan: number;
      readonly applyEffects?: (notes: AudioBuffer | null) => Promise<AudioBuffer>;
    }>,
    window: MidiRenderWindow,
    frames: number
  ) => Promise<AudioBuffer | null>;
}

type MixedMidiTrack = Parameters<ExportMidi['mix']>[0][number];

type MidiAdapter = Pick<PlayoutAdapter, 'prepareMidiRender'>;

/**
 * Asks the adapter for the MIDI of every MIDI track. For the start of an
 * export: the voices are those that play then. Give it every track, also one
 * that is not heard: they all count for the length of the file. Throws when the
 * adapter gives a track an `endTime` that is not a time.
 */
export function prepareExportMidi(
  tracks: readonly PlayoutTrack[],
  adapter: MidiAdapter | null | undefined
): ExportMidi {
  const renders = new Map<TrackId, MidiRender>();
  const endTimes = new Map<TrackId, number>();
  let endTime = 0;
  for (const track of tracks) {
    if (trackKind(track) !== 'midi') continue;
    const render = adapter?.prepareMidiRender?.(track);
    if (!render) continue;
    if (!(Number.isFinite(render.endTime) && render.endTime >= 0)) {
      throw new Error(
        `[waveform-playlist] export: prepareMidiRender() of the playout adapter gave MIDI track ` +
          `"${track.id}" the endTime ${shownValue(render.endTime)}; it must be a number of seconds, 0 or more`
      );
    }
    renders.set(track.id, render);
    endTimes.set(track.id, render.endTime);
    endTime = Math.max(endTime, render.endTime);
  }
  return {
    endTimes,
    endTime,
    refusal: refusalOf(adapter),
    mix: (heard, window, frames) => mixTracks(renders, heard, window, frames),
  };
}

async function mixTracks(
  renders: ReadonlyMap<TrackId, MidiRender>,
  tracks: readonly MixedMidiTrack[],
  window: MidiRenderWindow,
  frames: number
): Promise<AudioBuffer | null> {
  let mix: AudioBuffer | null = null;
  for (const track of tracks) {
    const render = renders.get(track.id);
    if (render) mix = await withTrack(mix, track, render, window, frames);
  }
  return mix;
}

/** Adds one track to the mix. A call of its own: its buffers are let go when it returns. */
async function withTrack(
  mix: AudioBuffer | null,
  track: MixedMidiTrack,
  render: MidiRender,
  window: MidiRenderWindow,
  frames: number
): Promise<AudioBuffer | null> {
  const notes = await renderNotes(track.id, render, window);
  const sound = track.applyEffects ? await track.applyEffects(notes) : notes;
  if (!sound) return mix;
  const target =
    mix ?? new AudioBuffer({ numberOfChannels: 2, length: frames, sampleRate: window.sampleRate });
  // Playback pans a MIDI track with the mono law, also behind a stereo effect:
  // each side keeps to its side.
  const { ll, rr } = panMatrix(track.pan, 'mono');
  await addScaled(target, sound, 0, track.volume * ll);
  await addScaled(target, sound, 1, track.volume * rr);
  return target;
}

/**
 * Asks for no more of the window than the notes last: a long export with a few
 * notes stays cheap. `null` for a window that starts when they have faded out.
 * Throws when the adapter gives no audio, or audio at another rate.
 */
async function renderNotes(
  id: TrackId,
  render: MidiRender,
  window: MidiRenderWindow
): Promise<AudioBuffer | null> {
  const { startTime, duration, sampleRate } = window;
  // Up to the sample the last note ends in.
  const seconds = Math.ceil((render.endTime - startTime) * sampleRate) / sampleRate;
  if (!(seconds > 0)) return null;
  const notes: AudioBuffer | null | undefined = await render.render({
    ...window,
    duration: Math.min(duration, seconds),
  });
  if (notes?.sampleRate !== sampleRate) {
    throw new Error(
      `[waveform-playlist] export: the render() of prepareMidiRender() of the playout adapter gave ` +
        `${notes ? `audio with the sampleRate ${shownValue(notes.sampleRate)}` : shownValue(notes)} ` +
        `for MIDI track "${id}"; it must be an AudioBuffer at the ${sampleRate} Hz it is asked for`
    );
  }
  return notes;
}

/** How many frames are added before the page's other tasks get a turn: a few ms. */
const FRAMES_PER_TASK = 2_000_000;

/** Adds one side of `sound`, whose only channel is both when it is mono. */
async function addScaled(
  mix: AudioBuffer,
  sound: AudioBuffer,
  side: 0 | 1,
  gain: number
): Promise<void> {
  const target = mix.getChannelData(side);
  const samples = sound.getChannelData(Math.min(side, sound.numberOfChannels - 1));
  const length = Math.min(target.length, samples.length);
  for (let start = 0; start < length; start += FRAMES_PER_TASK) {
    const end = Math.min(length, start + FRAMES_PER_TASK);
    for (let i = start; i < end; i++) target[i] += samples[i] * gain;
    await nextTask();
  }
}

/** Lets the page's other tasks run. By a message: a hidden tab slows its timers down. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

function refusalOf(adapter: MidiAdapter | null | undefined): string | null {
  if (!adapter) return 'there is no playout adapter to render it';
  if (!adapter.prepareMidiRender) {
    return 'the playout adapter does not render MIDI (it has no prepareMidiRender())';
  }
  return null;
}

/**
 * Warns, once for each of the `heard` tracks, that its notes in the window of
 * the export are not in the file.
 */
export function warnMidiLeftOut(
  { refusal }: ExportMidi,
  heard: readonly PlayoutTrack[],
  { startTime, duration }: Omit<MidiRenderWindow, 'sampleRate'>
): void {
  if (refusal === null) return;
  for (const track of heard) {
    const isMissing = track.clips.some(
      (clip) =>
        clipKind(clip) === 'midi' &&
        clip.midiNotes!.length > 0 &&
        clip.start < startTime + duration &&
        clip.start + clip.duration > startTime
    );
    if (isMissing) {
      console.warn(
        `[waveform-playlist] export: MIDI track "${track.id}" is left out of the audio: ${refusal}.`
      );
    }
  }
}
