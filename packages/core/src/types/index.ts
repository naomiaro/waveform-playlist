import type { TrackId } from '../ids';
import type { ClipSegment } from '../clipSegments';

/**
 * Peaks type - represents a typed array of interleaved min/max peak data
 */
export type Peaks = Int8Array | Int16Array;

/**
 * Bits type - number of bits for peak data
 */
export type Bits = 8 | 16;

/**
 * PeakData - result of peak extraction
 */
export interface PeakData {
  /** The width in pixels: the number of peak pairs, or fewer with `lineSamplesPerPixel`. */
  length: number;
  /** Array of peak data for each channel (interleaved min/max) */
  data: Peaks[];
  /** Bit depth of peak data */
  bits: Bits;
  /**
   * Set where the waveform is drawn as a line through the audio's samples, at
   * the closest zooms: each pair is one sample (its min and max are equal), and
   * this many of them fill a pixel, 2 or fewer, a fraction included. Without
   * it a pair fills a pixel, and is drawn as a bar.
   */
  lineSamplesPerPixel?: number;
  /**
   * Set where the pixels are of different lengths (a tempo that changes under a
   * clip on even bars): which of the pairs each stretch of pixels is drawn from,
   * the positions counted in pairs. With `lineSamplesPerPixel` the pairs are
   * single samples, and each stretch has a zoom of its own.
   */
  segments?: readonly ClipSegment[];
}

export interface WaveformConfig {
  sampleRate: number;
  samplesPerPixel: number;
  waveHeight?: number;
  waveOutlineColor?: string;
  waveFillColor?: string;
  waveProgressColor?: string;
}

export interface AudioBuffer {
  length: number;
  duration: number;
  numberOfChannels: number;
  sampleRate: number;
  getChannelData(channel: number): Float32Array;
}

export interface Track {
  id: TrackId;
  name: string;
  src?: string | AudioBuffer; // Support both URL strings and AudioBuffer objects
  gain: number;
  muted: boolean;
  soloed: boolean;
  stereoPan: number;
  startTime: number;
  endTime?: number;
  fadeIn?: Fade;
  fadeOut?: Fade;
  cueIn?: number;
  cueOut?: number;
}

/**
 * Simple fade configuration
 */
export interface Fade {
  /** Duration of the fade in seconds */
  readonly duration: number;
  /** Type of fade curve (default: `DEFAULT_FADE_TYPE`, logarithmic) */
  readonly type?: FadeType;
}

export type FadeType = 'logarithmic' | 'linear' | 'sCurve' | 'exponential';

/**
 * Alias for Fade — used by media-element-playout and playout packages
 */
export type FadeConfig = Fade;

export interface PlayoutState {
  isPlaying: boolean;
  isPaused: boolean;
  cursor: number;
  duration: number;
}

export interface TimeSelection {
  start: number;
  end: number;
}

export enum InteractionState {
  Cursor = 'cursor',
  Select = 'select',
  Shift = 'shift',
  FadeIn = 'fadein',
  FadeOut = 'fadeout',
}

// Export clip-based model types
export * from './clip';

// Export spectrogram types
export * from './spectrogram';

// Export annotation types
export * from './annotations';
