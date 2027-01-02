/**
 * An engine on an adapter that keeps the tracks it was given, refuses a call
 * about a track it does not have, and notes who can be heard after each call.
 */
import { expect } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import type { AudioClip, ClipTrack, PlayoutTrack } from '@waveform-playlist/core';
import { createArrangement } from '../../index';
import { EditorEngine } from '../../EditorEngine';
import { recordingAdapter } from './recordingAdapter';
import type { RecordingAdapterOptions } from './recordingAdapter';

export const clip = (id: string, start = 0): AudioClip => ({
  id,
  start,
  duration: 1,
  offset: 0,
  sourceDuration: 2,
  gain: 1,
});
export const track = (id: string, fields: Partial<ClipTrack> = {}): ClipTrack => ({
  ...createTrack({ name: id, clips: [clip(`${id}1`)] }),
  ...fields,
  id,
});

interface Model {
  readonly tracks: Map<string, PlayoutTrack>;
  /** The ids that could be heard after each call. */
  readonly heard: string[][];
}

/** Also keeps the tracks the adapter has, and refuses a call about one it does not have. */
export function setupModel(tracks: ClipTrack[], options: RecordingAdapterOptions = {}) {
  const adapter = recordingAdapter(options);
  const model: Model = { tracks: new Map(), heard: [] };
  const known = (id: string): PlayoutTrack => {
    const found = model.tracks.get(id);
    if (!found) throw new Error(`told of ${id}, which it does not have`);
    return found;
  };
  const apply: Record<string, (...args: never[]) => void> = {
    setTracks: (all: readonly PlayoutTrack[]) => {
      model.tracks.clear();
      for (const one of all) model.tracks.set(one.id, one);
    },
    addTrack: (one: PlayoutTrack) => {
      if (model.tracks.has(one.id)) throw new Error(`given ${one.id} twice`);
      model.tracks.set(one.id, one);
    },
    removeTrack: (id: string) => {
      known(id);
      model.tracks.delete(id);
    },
    updateTrack: (id: string, one: PlayoutTrack) => {
      known(id);
      model.tracks.set(id, one);
    },
    setTrackSolo: (id: string, soloed: boolean) =>
      void model.tracks.set(id, { ...known(id), soloed }),
    setTrackMute: (id: string, muted: boolean) =>
      void model.tracks.set(id, { ...known(id), muted }),
    setTrackVolume: (id: string, volume: number) =>
      void model.tracks.set(id, { ...known(id), volume }),
  };
  const methods = adapter as unknown as Record<string, (...args: unknown[]) => void>;
  for (const [name, change] of Object.entries(apply)) {
    const record = methods[name];
    if (!record) continue;
    methods[name] = (...args) => {
      record(...args);
      change(...(args as never[]));
      const all = [...model.tracks.values()];
      const isSolo = all.some((t) => t.soloed);
      model.heard.push(all.filter((t) => !t.muted && (t.soloed || !isSolo)).map((t) => t.id));
    };
  }
  const arrangement = createArrangement({ tracks });
  const engine = new EditorEngine({ adapter, arrangement });
  const forget = () => {
    adapter.reset();
    model.heard.length = 0;
  };
  forget();
  /** Each call as its method and the track it names. */
  const calls = () =>
    adapter.calls.map(({ method, args }) => {
      const [first] = args as [string | { id: string } | readonly { id: string }[]];
      if (Array.isArray(first)) return `${method} ${first.map((t) => t.id).join(' ')}`;
      return `${method} ${typeof first === 'string' ? first : (first as { id: string }).id}`;
    });
  const transaction = (edit: () => void) => {
    arrangement.beginTransaction();
    edit();
    arrangement.commitTransaction();
    forget();
  };
  /** The adapter has what the engine plays. */
  const expectInStep = () => {
    const wanted = new Map(engine.getState().tracks.map((t) => [t.id, t]));
    expect([...model.tracks.keys()].sort()).toEqual([...wanted.keys()].sort());
    for (const [id, one] of model.tracks) {
      const sounds = ({ clips, volume, muted, soloed }: PlayoutTrack) => ({
        clips,
        volume,
        muted,
        soloed,
      });
      expect(sounds(one)).toEqual(sounds(wanted.get(id)!));
    }
  };
  return { adapter, arrangement, engine, model, forget, calls, transaction, expectInStep };
}
