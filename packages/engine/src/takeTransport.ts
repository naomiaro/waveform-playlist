/**
 * What Play, Pause and Stop do while a take runs (#1294): the one rule both
 * editors call. Exported for them (`@waveform-playlist/browser` and
 * `@dawcore/components`); an app presses their controls instead.
 */
import type { RecordingTake } from './arrangement/takes';

interface TakeTransportHost {
  /** The arrangement's running takes. */
  takes(): readonly RecordingTake[];
  isPlaying(): boolean;
  /** Go on from the cursor, never the selection. A Stop still returns to where that play began. */
  play(): void;
  pause(): void;
  stop(): void;
}

/** A pause made here: whether playback was running, and what forgets it. */
interface HeldPause {
  readonly wasPlaying: boolean;
  readonly takes: readonly RecordingTake[];
  release(): void;
}

/**
 * Each method returns false when it did nothing because no take is concerned:
 * the caller then does what it does without one. The same for a call the host
 * makes from inside one of these.
 */
export class TakeTransport {
  private _pause: HeldPause | null = null;
  private _acting = false;

  constructor(private readonly _host: TakeTransportHost) {}

  /** The Play/Pause button and Space. */
  toggle(): boolean {
    const takes = this._host.takes();
    if (takes.some((take) => phaseOf(take) === 'recording')) return this.pause();
    if (takes.some((take) => this._isPaused(take))) return this.resume();
    // Only starting: during playback the overdub is held; at rest the press is
    // the Play the overdub starts with.
    return this._host.isPlaying() ? this.pause() : false;
  }

  /** Pause the takes and playback. */
  pause(): boolean {
    return this._act((takes) => {
      const toPause = takes.filter((take) => !this._isPaused(take));
      const isPlaying = this._host.isPlaying();
      // With everything paused already, the first pause says what to resume.
      if (toPause.length > 0 || isPlaying) this._hold(takes, isPlaying);
      for (const take of toPause) take.pause();
      if (isPlaying) this._host.pause();
      return true;
    });
  }

  /** Resume the paused takes, and playback when it was paused with them. */
  resume(): boolean {
    return this._act((takes) => {
      const paused = takes.filter((take) => this._isPaused(take));
      if (paused.length === 0) return false;
      const wasPlaying = this._pause?.wasPlaying ?? false;
      this._pause?.release();
      for (const take of paused) take.resume();
      if (wasPlaying && !this._host.isPlaying()) this._host.play();
      return true;
    });
  }

  /** End and save the takes, and stop playback. */
  stop(): boolean {
    return this._act((takes) => {
      this._pause?.release();
      for (const take of takes) {
        take.stop().catch((err: unknown) => {
          console.warn('[waveform-playlist] The take could not be ended: ' + String(err));
        });
      }
      this._host.stop();
      return true;
    });
  }

  private _act(act: (takes: readonly RecordingTake[]) => boolean): boolean {
    const takes = this._host.takes();
    if (this._acting || takes.length === 0) return false;
    this._acting = true;
    try {
      return act(takes);
    } finally {
      this._acting = false;
    }
  }

  private _isPaused(take: RecordingTake): boolean {
    const phase = phaseOf(take);
    if (phase === 'starting') return this._pause?.takes.includes(take) ?? false;
    return phase === 'paused';
  }

  /** Remember the pause until one of its takes goes on or ends without us. */
  private _hold(takes: readonly RecordingTake[], wasPlaying: boolean): void {
    this._pause?.release();
    const unsubscribes = takes.map((take) =>
      take.phase.subscribe((phase) => {
        if (phase === 'recording' || phase === 'stopping') held.release();
      })
    );
    const held: HeldPause = {
      wasPlaying,
      takes,
      release: () => {
        for (const unsubscribe of unsubscribes) unsubscribe();
        if (this._pause === held) this._pause = null;
      },
    };
    this._pause = held;
  }
}

const phaseOf = (take: RecordingTake) => take.phase.getSnapshot();
