import {
  clipKind,
  shownValue,
  trackKind,
  type PlayoutTrack,
  type TrackId,
} from '@waveform-playlist/core';
import type { MidiRender, MidiRenderWindow, PlayoutAdapter } from './types';

/** The MIDI of one track of an export. */
interface TrackMidi extends Pick<MidiRender, 'endTime'> {
  /**
   * The track's notes in the window (`MidiRender.render`): a buffer that starts
   * with the window and ends with the last note, so it can be shorter. `null`
   * for a window that starts when they have all faded out.
   */
  render(window: MidiRenderWindow): Promise<AudioBuffer | null>;
}

/** The MIDI tracks of an export, ready to be rendered. */
export interface ExportMidi {
  /** By track id. A track without notes has none, nor has any when the adapter renders no MIDI. */
  readonly renders: ReadonlyMap<TrackId, TrackMidi>;
  /** When the last note of them all has faded out, in seconds on the timeline; 0 with none. */
  readonly endTime: number;
  /** Why no MIDI can be rendered, or `null` when it can. */
  readonly refusal: string | null;
}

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
  const renders = new Map<TrackId, TrackMidi>();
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
    renders.set(track.id, untilItsEnd(render));
    endTime = Math.max(endTime, render.endTime);
  }
  return { renders, endTime, refusal: refusalOf(adapter) };
}

/** Asks `render` for no more than its notes: a long export with a few notes stays cheap. */
function untilItsEnd(render: MidiRender): TrackMidi {
  const { endTime } = render;
  return {
    endTime,
    async render(window) {
      const { startTime, sampleRate } = window;
      // Up to the sample the last note ends in.
      const seconds = Math.ceil((endTime - startTime) * sampleRate) / sampleRate;
      if (!(seconds > 0)) return null;
      return render.render({ ...window, duration: Math.min(window.duration, seconds) });
    },
  };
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
