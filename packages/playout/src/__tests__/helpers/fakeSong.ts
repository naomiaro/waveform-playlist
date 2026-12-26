/**
 * Stands in for `songTempo.ts` in a test of what a track builds and starts:
 * `vi.mock('../songTempo', async () => (await import('./helpers/fakeSong')).fakeSongTempo)`.
 * How events fire on a real Transport is in `transportTempo.test.ts` and `loopWrap.test.ts`.
 */
import { vi, type Mock } from 'vitest';
import type { RunningStretch, SongEvent, SongPlay } from '../../songTempo';

const LOOKAHEAD = 0.1;

type Method = Mock<(...args: never[]) => unknown>;
interface FakeSong {
  events: SongEvent[];
  position: number | null;
  at: number;
  schedule: Mock<(seconds: number, callback: (time: number) => void) => SongEvent>;
  clear: Mock<(event: SongEvent) => void>;
  isLeftToTone(event: SongEvent, position: number): boolean;
  isPlayedByAnother(): boolean;
  stretches(): RunningStretch[];
  countIn: Method;
  follow: Method;
  letGo: Method;
  rest: Method;
  setLoop: Method;
  setMusicalTime: Method;
  start: Mock<(owner: object, play: SongPlay) => void>;
  reset(): void;
}

export const song: FakeSong = {
  /** What is scheduled, in the order it was. */
  events: [],
  /** Where a play is, the lookahead ahead of what is heard at the context time `at`; none by default. */
  position: null,
  at: 0,
  schedule: vi.fn((seconds: number, callback: (time: number) => void) => {
    const event = { seconds, callback };
    song.events.push(event);
    return event;
  }),
  clear: vi.fn((event: SongEvent) => {
    song.events = song.events.filter((other) => other !== event);
  }),
  isLeftToTone: (event: SongEvent, position: number) => event.seconds > position,
  stretches: () =>
    song.position === null
      ? []
      : [{ time: song.at, audible: song.position - LOOKAHEAD, scheduling: song.position }],
  follow: vi.fn(),
  countIn: vi.fn(),
  setMusicalTime: vi.fn(),
  letGo: vi.fn(),
  start: vi.fn(),
  rest: vi.fn(),
  setLoop: vi.fn(),
  isPlayedByAnother: () => false,
  reset: () => {
    song.schedule.mockClear();
    song.clear.mockClear();
    Object.assign(song, { events: [], position: null, at: 0 });
  },
};

export const fakeSongTempo: { songTempo(): FakeSong } = { songTempo: () => song };
