import { vi } from 'vitest';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import { Transport } from '../../transport';
import type { TransportOptions } from '../../types';
import { DEFAULT_TIMER_INTERVAL_MS } from '../../core/timer';

/** A transport over a context that writes down what its sources were told. */

export const RATE = 48000;

/** What one source was told: its context times, and where in the buffer it starts. */
export interface Played {
  start: number;
  offset: number;
  /** When it goes quiet: its own length, or an earlier stop. */
  end: number;
  /** Whether it is connected through to the context's destination. */
  isConnected: () => boolean;
  /** As the context does once it has ended. */
  onended?: () => void;
}

export interface MockNode {
  outputs: Set<MockNode>;
  disconnect?: (to?: MockNode) => void;
}

const leadsTo = (node: MockNode, end: MockNode, seen = new Set<MockNode>()): boolean => {
  if (node === end) return true;
  seen.add(node);
  return [...(node.outputs ?? [])].some((next) => !seen.has(next) && leadsTo(next, end, seen));
};

export function mockContext(): {
  context: { currentTime: number; createGain: () => MockNode };
  played: Played[];
} {
  const played: Played[] = [];
  const param = () => ({
    value: 1,
    linearRampToValueAtTime: vi.fn(),
    setValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });
  const edges = () => {
    const outputs = new Set<MockNode>();
    const connect = vi.fn((to: MockNode) => void outputs.add(to));
    const disconnect = vi.fn((to?: MockNode) => void (to ? outputs.delete(to) : outputs.clear()));
    return { outputs, connect, disconnect };
  };
  const node = () => ({ gain: param(), ...edges() });
  const destination = node();
  const context = {
    sampleRate: RATE,
    currentTime: 0,
    state: 'running',
    destination,
    createGain: vi.fn(node),
    createChannelSplitter: vi.fn(node),
    createChannelMerger: vi.fn(node),
    createBuffer: vi.fn((channels: number, length: number, rate: number) => ({
      duration: length / rate,
      length,
      sampleRate: rate,
      numberOfChannels: channels,
      getChannelData: () => new Float32Array(length),
    })),
    createBufferSource: vi.fn(() => {
      const own = edges();
      const isConnected = () => leadsTo(own, destination);
      const sound: Played = { start: NaN, offset: NaN, end: NaN, isConnected };
      const ended: (() => void)[] = [];
      let ownEnd = NaN;
      return {
        buffer: null,
        ...own,
        addEventListener: vi.fn((_: 'ended', listener: () => void) => void ended.push(listener)),
        removeEventListener: vi.fn(),
        // A click is started with a time alone.
        start: (when: number, offset: number, duration = 0.04) => {
          sound.start = Math.max(when, context.currentTime);
          sound.offset = offset;
          ownEnd = sound.start + duration;
          sound.end = ownEnd;
          sound.onended = () => ended.forEach((listener) => listener());
          played.push(sound);
        },
        // As in a browser: the last stop() counts, a past time is now, and one
        // that has stopped stays stopped.
        stop: (when = 0) => {
          if (context.currentTime >= sound.end) return;
          sound.end = Math.min(ownEnd, Math.max(when, context.currentTime));
        },
      };
    }),
  };
  return { context, played };
}

export function trackWithClip(start: number, duration: number): ClipTrack {
  const clip = {
    id: 'clip',
    start,
    offset: start,
    duration,
    sourceDuration: 20,
    gain: 1,
    audioBuffer: { duration: 20, length: 20 * RATE, sampleRate: RATE, numberOfChannels: 1 },
  } as unknown as AudioClip;
  return {
    id: 'track',
    kind: 'audio',
    name: 'Track',
    clips: [clip],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  };
}

export function setUp(clipStart: number, clipDuration = 8, options?: TransportOptions) {
  const { context, played } = mockContext();
  const transport = new Transport(context as unknown as AudioContext, options);
  transport.setTracks([trackWithClip(clipStart, clipDuration)]);
  let now = 0;
  const advanceTo = (seconds: number) => {
    while (now < seconds - 1e-9) {
      now += DEFAULT_TIMER_INTERVAL_MS / 1000;
      context.currentTime = now;
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    }
  };
  /** Time passes with no timer tick, then one comes. */
  const stall = (seconds: number) => {
    now += seconds;
    context.currentTime = now;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
  };
  /** Time passes, and no timer tick has come yet. */
  const hold = (seconds: number) => {
    now += seconds;
    context.currentTime = now;
  };
  /** From now on each reading of the context's clock finds it a quantum on. */
  const creep = () => {
    let reading = context.currentTime;
    Object.defineProperty(context, 'currentTime', {
      get: () => (reading += 128 / RATE),
      set: (seconds: number) => {
        reading = seconds;
      },
    });
  };
  /** The context's clock goes back, and the ticks go on from there. */
  const rebase = (seconds: number) => {
    now -= seconds;
    context.currentTime = now;
  };
  return { context, transport, played, advanceTo, stall, hold, creep, rebase };
}

/** The places in the clip that sound at a context time. The clips here hold
 *  their own time (`offset` is `start`), so it is the position that is heard. */
export function heardAt(played: Played[], time: number): number[] {
  return played
    .filter((sound) => sound.start <= time && time < sound.end)
    .map((sound) => Number((sound.offset + time - sound.start).toFixed(6)));
}
