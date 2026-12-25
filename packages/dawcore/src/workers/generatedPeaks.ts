import type WaveformData from 'waveform-data';

/** Generated peaks, with the scale the worker was asked for (React's `askedScale`). */
interface Entry {
  readonly data: WaveformData;
  readonly askedScale: number;
}

/**
 * The peaks the worker generated, by audio buffer: those at the base scale,
 * which stay as long as the audio does, and beside them finer ones for a close
 * zoom, which `keepFine` frees. At a scale of 1 those are as large as the audio
 * (#1262). A zoom the base scale serves is cut from the small ones.
 */
export class GeneratedPeaks {
  private readonly _base = new WeakMap<AudioBuffer, Entry>();
  private _fine = new WeakMap<AudioBuffer, Entry>();
  private _holdsFine = false;

  constructor(private readonly _baseScale: number) {}

  /** Whether there may be finer peaks to free. */
  get holdsFine(): boolean {
    return this._holdsFine;
  }

  set(audio: AudioBuffer, data: WaveformData, askedScale = data.scale): void {
    if (askedScale >= this._baseScale) {
      this._base.set(audio, { data, askedScale });
      return;
    }
    this._fine.set(audio, { data, askedScale });
    this._holdsFine = true;
  }

  /** The buffer's peaks, when there are some asked for at `scale` or finer. */
  at(audio: AudioBuffer, scale: number): WaveformData | undefined {
    const base = this._base.get(audio);
    if (base && base.askedScale <= scale) return base.data;
    const fine = this._fine.get(audio);
    if (!fine || fine.askedScale > scale) return undefined;
    if (scale < this._baseScale) return fine.data;
    // A page that opened zoomed in has no base ones yet: made from the finer.
    const data =
      fine.data.scale < this._baseScale
        ? fine.data.resample({ scale: this._baseScale })
        : fine.data;
    this._base.set(audio, { data, askedScale: this._baseScale });
    return data;
  }

  /** Whether there are any for the buffer, also when they are too coarse. */
  has(audio: AudioBuffer): boolean {
    return this._fine.has(audio) || this._base.has(audio);
  }

  /** Free the finer peaks of every other buffer, one only the undo history holds included. */
  keepFine(audios: Iterable<AudioBuffer>): void {
    const kept = new WeakMap<AudioBuffer, Entry>();
    this._holdsFine = false;
    for (const audio of audios) {
      const fine = this._fine.get(audio);
      if (!fine) continue;
      kept.set(audio, fine);
      this._holdsFine = true;
    }
    this._fine = kept;
  }
}
