import { getTransport, Part } from 'tone';
import type { MidiClipInfo } from './MidiToneTrack';
import { noteInWindow } from './midiWindow';
import { isLeftToEvent, mayStartFrom } from './transportTicks';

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

/** The notes of a clip on the Transport. */
export interface ScheduledNotes {
  part: Part;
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
): ScheduledNotes {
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

  const transport = getTransport();
  // A Part keeps a note at its ROUNDED tick (ToneEvent rounds its start offset).
  const ticks = new Map<PlayedNote, number>(
    events.map((event) => [event, Math.round(transport.toTicks(event.time))])
  );
  // The notes `soundingAt` has: no event starts them in this pass.
  let byHand = new Set<PlayedNote>();

  const lastFired = new Map<PlayedNote, number>();
  const part = new Part((time, event: (typeof events)[number]) => {
    if (byHand.has(event) || !mayStartFrom(transport)) return;
    const last = lastFired.get(event);
    if (last !== undefined && Math.abs(time - last) < SAME_FIRING_SECONDS) return;
    lastFired.set(event, time);
    play(event, time);
  }, events);
  // The Part starts with the Transport.
  part.start(0);
  return {
    part,
    setScheduleGuardOffset: (offset) => {
      byHand = new Set(
        events.filter((event) => !isLeftToEvent(ticks.get(event) ?? 0, event.time, offset))
      );
    },
    soundingAt: (offset) =>
      events
        .filter((event) => byHand.has(event) && event.time + event.duration > offset)
        .map(({ time, ...note }) => ({
          note: { ...note, duration: note.duration - Math.max(0, offset - time) },
          delay: Math.max(0, time - offset),
        })),
  };
}
