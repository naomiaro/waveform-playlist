/**
 * Tone's `OfflineContext` with a clock that a hidden tab does not slow down.
 *
 * `OfflineContext.render()` runs the clock (the ticks that drive the transport)
 * before the audio, and waits for a `setTimeout` after every second of audio.
 * Browsers run the timers of a hidden tab once a second, later once a minute,
 * so an export with a 60 s tail took over a minute there. This clock yields as
 * often, by a message, which is not throttled.
 *
 * browser's WAV export and the render of a MIDI track (`midiRender.ts`) use it.
 */
import { OfflineContext, getContext, setContext } from 'tone';
import { isNativeGlobalContext } from './audioContext';

/** Samples between two ticks, as in `OfflineContext`. */
export const TICK_FRAMES = 128;

/**
 * How much before a whole sample a sound is started, in samples. A browser
 * starts it at the next one, so a rounding error in the last digit of a time
 * that means a whole sample can move the sound by one, and two renders of one
 * session then differ.
 */
export const EARLY_SAMPLES = 1 / 1024;

/** Lets the page's other tasks run, also in a hidden tab. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

export class ExportOfflineContext extends OfflineContext {
  /** Undefined while the constructor of `OfflineContext` runs. */
  private clockSeconds: number | undefined = 0;

  override now(): number {
    return this.clockSeconds ?? 0;
  }

  override get currentTime(): number {
    return this.clockSeconds ?? 0;
  }

  /** Runs the clock over `seconds`, then renders the audio. */
  async renderAudio(seconds: number): Promise<AudioBuffer> {
    await this.workletsAreReady();
    await this.runClock(seconds);
    return this._context.startRendering();
  }

  private async runClock(seconds: number): Promise<void> {
    const ticksPerYield = Math.floor(this.sampleRate / TICK_FRAMES);
    // One tick past the end: a tick schedules what came up since the one before,
    // so a note or a release after the last whole block needs it.
    const end = seconds + TICK_FRAMES / this.sampleRate;
    for (let tick = 1; this.now() < end; tick++) {
      this.tick();
      // Not a sum of steps, which would add up their rounding errors: Tone
      // starts an oscillator at the clock's time.
      this.clockSeconds = (tick * TICK_FRAMES - EARLY_SAMPLES) / this.sampleRate;
      if (tick % ticksPerYield === 0) await nextTask();
    }
  }

  /** The callbacks of one tick; a Tone node made in one belongs to this context, as in Tone 15.5. */
  private tick(): void {
    const live = getContext();
    setContext(this);
    try {
      this.emit('tick');
    } finally {
      setContext(live);
    }
  }
}

/**
 * The seconds to ask Tone for. It multiplies them by the rate and the context
 * drops the fraction: seconds a rounding step short of a whole frame would
 * lose it.
 */
function secondsForTone(frames: number, sampleRate: number): number {
  const seconds = frames / sampleRate;
  return Math.floor(seconds * sampleRate) < frames ? (frames + 0.5) / sampleRate : seconds;
}

/**
 * An offline context of `frames` frames in the mode of the global context: a
 * native `OfflineAudioContext` in native-context mode, else Tone's default
 * (standardized-audio-context).
 */
export function createExportOfflineContext(
  channels: number,
  frames: number,
  sampleRate: number
): ExportOfflineContext {
  return isNativeGlobalContext()
    ? new ExportOfflineContext(
        new OfflineAudioContext({ numberOfChannels: channels, length: frames, sampleRate })
      )
    : new ExportOfflineContext(channels, secondsForTone(frames, sampleRate), sampleRate);
}
