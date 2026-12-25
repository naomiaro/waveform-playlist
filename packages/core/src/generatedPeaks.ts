/**
 * The peaks an editor generated from its audio, and the one rule of both
 * editors for how fine they are made and how long they are kept (maintainer,
 * 2026-12-24, #1262). Each editor asks its worker and draws by itself.
 */
import { generatedPeaksScale } from './sampleLine';

/** What is held: waveform-data's `WaveformData`, which core does not import. */
export interface ResampledPeaks<T> {
  readonly scale: number;
  resample(options: { scale: number }): T;
}

/** Generated peaks, with the scale the worker was asked for. */
interface Entry<T> {
  readonly data: T;
  readonly askedScale: number;
}

/** Samples per peak of the base peaks: an AudioWorklet's block. */
const BASE_SCALE = 128;

/** How long the view rests before the peaks only a closer zoom needs are freed. */
const REST_MS = 2000;

/**
 * Generated peaks by audio buffer: those at the base scale or coarser, which
 * stay as long as the audio does, and beside them finer ones for a close zoom,
 * which are freed. At a scale of 1 those are as large as the audio. A zoom the
 * base ones serve is cut from the small ones.
 */
export class GeneratedPeaks<T extends ResampledPeaks<T>> {
  private readonly _base = new WeakMap<AudioBuffer, Entry<T>>();
  private _fine = new WeakMap<AudioBuffer, Entry<T>>();
  private _holdsFine = false;
  private _timer: ReturnType<typeof setTimeout> | undefined;
  private _release: (() => void) | undefined;

  constructor(private readonly _baseScale = BASE_SCALE) {}

  /**
   * The scale to generate peaks at for a zoom, a whole number: the base scale,
   * or for a finer zoom the base scale halved until it is fine enough, at least
   * 1. So a zoom in by small steps asks for one job per halving.
   */
  scaleFor(samplesPerPixel: number, viewRate: number, peaksRate: number): number {
    const needed = generatedPeaksScale(samplesPerPixel, viewRate, peaksRate);
    let scale = this._baseScale;
    while (scale > needed && scale > 1) scale = Math.floor(scale / 2);
    return scale;
  }

  /** Whether peaks at this scale are finer than the ones that stay. */
  isFine(scale: number): boolean {
    return scale < this._baseScale;
  }

  set(audio: AudioBuffer, data: T, askedScale: number = data.scale): void {
    if (!this.isFine(askedScale)) {
      this._base.set(audio, { data, askedScale });
      return;
    }
    this._fine.set(audio, { data, askedScale });
    this._holdsFine = true;
  }

  /** The buffer's peaks, when there are some asked for at `scale` or finer. */
  at(audio: AudioBuffer, scale: number): T | undefined {
    const base = this._base.get(audio);
    if (base && base.askedScale <= scale) return base.data;
    const fine = this._fine.get(audio);
    if (!fine || fine.askedScale > scale) return undefined;
    if (this.isFine(scale)) return fine.data;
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

  /**
   * Free the finer peaks once the view has rested for 2 s, but those of the
   * buffers `needed` names then: the ones whose `scaleFor` the zoom shown `isFine`. Call it after every change of the zoom, the clips or
   * the peaks; each call starts the wait again. Not at once, or a zoom back and
   * forth would generate them each time. A buffer only the undo history holds
   * is not needed. What is drawn is a cut of its own.
   */
  releaseFineAtRest(needed: () => Iterable<AudioBuffer>): void {
    clearTimeout(this._timer);
    this._release = undefined;
    if (!this._holdsFine) return;
    this._release = () => this._keepFine(needed());
    this._timer = setTimeout(() => this.releaseFineNow(), REST_MS);
  }

  /** End a wait of `releaseFineAtRest` and free them now: the view has gone. */
  releaseFineNow(): void {
    clearTimeout(this._timer);
    const release = this._release;
    this._release = undefined;
    release?.();
  }

  private _keepFine(audios: Iterable<AudioBuffer>): void {
    const kept = new WeakMap<AudioBuffer, Entry<T>>();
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
