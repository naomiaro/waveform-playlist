import { Part } from 'tone';
import type { MidiClipInfo } from './MidiToneTrack';
import { noteInWindow } from './midiWindow';

/** A note of a clip as it is played: its name and level, and the seconds that sound. */
export interface PlayedNote {
  note: string;
  midi: number;
  duration: number;
  velocity: number;
  channel?: number;
}

/**
 * Two firings of one note closer than this are one firing, in seconds. Far
 * above rounding, and far below the time a loop or a restart needs to reach
 * the same note again.
 */
const SAME_FIRING_SECONDS = 0.001;

/**
 * Schedules the notes of a clip on the Transport, each at its place inside the
 * clip's window, and calls `play` once when each is due.
 *
 * "Once" is the work of this function: an offline render in Tone 15.1 advances
 * its clock in 128-frame blocks and emits a tick that lands on a block's edge
 * in both blocks, so a note there (at 48 kHz, some whole seconds) fires twice
 * at one time, and sounds twice as loud (#759). Tone 15.5 does not.
 */
export function scheduleClipNotes(
  clip: MidiClipInfo,
  clipStart: number,
  play: (note: PlayedNote, time: number) => void
): Part {
  const events = clip.notes.flatMap((note) => {
    const sounding = noteInWindow(note, clip);
    if (!sounding) return [];
    return [
      {
        time: clipStart + sounding.start,
        note: note.name,
        midi: note.midi,
        duration: sounding.duration,
        velocity: note.velocity,
        channel: note.channel,
      },
    ];
  });

  const lastFired = new Map<PlayedNote, number>();
  const part = new Part((time, event: (typeof events)[number]) => {
    const last = lastFired.get(event);
    if (last !== undefined && Math.abs(time - last) < SAME_FIRING_SECONDS) return;
    lastFired.set(event, time);
    play(event, time);
  }, events);
  // The Part starts with the Transport.
  part.start(0);
  return part;
}
