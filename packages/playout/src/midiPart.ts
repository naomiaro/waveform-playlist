import type { MidiClipInfo } from './MidiToneTrack';
import { noteInWindow } from './midiWindow';
import type { SongEvent } from './songPlay';
import { songTempo } from './songTempo';

/** A note of a clip as it is played: its name and level, and the seconds that sound. */
export interface PlayedNote {
  note: string;
  midi: number;
  duration: number;
  velocity: number;
  channel?: number;
}

/** The notes of a clip on the Transport. */
export interface ScheduledNotes {
  /** Takes the notes off the Transport. */
  dispose(): void;
  /**
   * Leaves the notes after `offset` (seconds) to the Transport; those at or
   * before it are `soundingAt`'s, so each note is started once.
   */
  setScheduleGuardOffset(offset: number): void;
  /**
   * The notes that have not ended at `offset` and that no event will start, as
   * `setScheduleGuardOffset` decided it:
   * with what is left of them, and how long after `offset` they start.
   */
  soundingAt(offset: number): { note: PlayedNote; delay: number }[];
}

/** A note where it is on the timeline, in seconds. */
interface PlacedNote extends PlayedNote {
  time: number;
}

/**
 * Schedules the notes of a clip on the Transport, each at its place inside the
 * clip's window, and calls `play` once when each is due. One event for each
 * note: a Tone.js `Part` would round it to a whole tick.
 */
export function scheduleClipNotes(
  clip: MidiClipInfo,
  clipStart: number,
  play: (note: PlayedNote, time: number) => void
): ScheduledNotes {
  const song = songTempo();
  // The notes `soundingAt` has: no event starts them in this pass.
  let byHand = new Set<PlacedNote>();
  const notes = clip.notes.flatMap((timed): { note: PlacedNote; event: SongEvent }[] => {
    const sounding = noteInWindow(timed, clip.duration);
    if (!sounding) return [];
    const given = timed.note;
    const note = {
      time: clipStart + sounding.start,
      note: given.name,
      midi: given.midi,
      duration: sounding.duration,
      velocity: given.velocity,
      channel: given.channel,
    };
    const event = song.schedule(note.time, (time) => {
      if (!byHand.has(note)) play(note, time);
    });
    return [{ note, event }];
  });

  return {
    dispose: () => notes.forEach(({ event }) => song.clear(event)),
    setScheduleGuardOffset: (offset) => {
      byHand = new Set(
        notes.filter(({ event }) => !song.isLeftToTone(event, offset)).map(({ note }) => note)
      );
    },
    soundingAt: (offset) =>
      [...byHand]
        .filter(({ time, duration }) => time + duration > offset)
        .map(({ time, ...note }) => ({
          note: { ...note, duration: note.duration - Math.max(0, offset - time) },
          delay: Math.max(0, time - offset),
        })),
  };
}
