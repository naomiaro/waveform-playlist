import type { Playback, PlaybackPort } from '@waveform-playlist/core';

export type PlayStep = { readonly name: string } & Readonly<Record<string, unknown>>;

/** Random numbers from 0 to 1, the same for the same seed. */
export function randomOf(seed: number): () => number;

/** What playback looks like from outside. */
export interface PlayLook {
  readonly state: {
    readonly isPlaying: boolean;
    readonly isPaused: boolean;
    readonly isStarting: boolean;
    readonly time: number;
    readonly isAudible: boolean;
    readonly end: number | undefined;
    readonly takes: number;
  };
  readonly news: readonly string[];
}

export interface ModelPlayer {
  readonly playback: Playback<string>;
  run(step: PlayStep): boolean;
  look(): PlayLook;
}

export interface PlayDifference {
  readonly step: string;
  readonly before: string;
  readonly part: 'news' | 'state';
  readonly want: string;
  readonly got: string;
  readonly done: string;
}

export const SEQUENCE_ANNOTATIONS: Readonly<
  Record<'a' | 'b', { readonly start: number; readonly end: number }>
>;

export function playSequence(
  seed: number,
  options?: { readonly length?: number; readonly only?: readonly string[] }
): readonly PlayStep[];

export function createModelPlayer(
  createPlayback: (port: PlaybackPort<string>) => Playback<string>,
  options?: {
    readonly replaced?: 'playerGone' | 'playerReplaced' | 'playerSwapped' | 'audioChanged';
    readonly endsAtSelection?: boolean;
  }
): ModelPlayer;

export function comparePlayers(
  sequence: readonly PlayStep[],
  model: ModelPlayer,
  player: { run(step: PlayStep): Promise<void>; look(): PlayLook }
): Promise<readonly PlayDifference[]>;

/** The audio of the sequences: what sounds, and what each step does to it. */
export interface SequenceAudio<Adapter> {
  newAdapter(): Adapter;
  look(): { isAudible: boolean; end: number | undefined };
  advance(by: number): void;
  suspend(): void;
  answer(): void;
  refuse(): void;
  arm(call: string): void;
}

export function createSequenceAudio<Adapter extends { audioContext: object }>(
  makeAdapter: () => Adapter
): SequenceAudio<Adapter>;
