/** What `SongTempo` is told about a play, and tells of it. */

/** Something that begins at a place of the song: a clip, or a note. */
export interface SongEvent {
  readonly seconds: number;
  readonly callback: (time: number) => void;
}

export interface SongLoop {
  start: number;
  end: number;
}

/** What a play calls, each with the context time it happens at. */
export interface SongPlayer {
  /** The song goes on from `seconds` at `time`, up to the lookahead from now. */
  onPass(time: number, seconds: number): void;
  /** What sounds is to stop at `time`, up to the lookahead from now: a bounded play ends then. */
  onStop(time: number): void;
  /** The end is heard. The play is over: the Transport is paused and rests there. */
  onEnd(): void;
}

export interface SongPlay extends SongPlayer {
  /** The context time at which the song is at `seconds`. */
  time: number;
  seconds: number;
  loop: SongLoop | null;
  /** Where a bounded play ends, in seconds of the song. */
  end?: number;
}

/** A stretch of a running play that is scheduled and is not over yet. */
export interface RunningStretch {
  /** The context time a source that joins now starts at; it is heard at `audible`. */
  time: number;
  /** The place heard at `time`, in seconds. */
  audible: number;
  /** The place up to which events have fired, in seconds. */
  scheduling: number;
  /** The context time at which the stretch ends, if it does. */
  until?: number;
}
