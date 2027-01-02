/**
 * Real Tone.js under node: just enough of the Web Audio API for its clock, and
 * a time that only the test moves. Import it BEFORE 'tone' (Tone reads the
 * audio classes from `window` as it loads).
 *
 * What a page would hear is recorded: `sources` keeps every buffer source with
 * the times it was given, as a native one treats them.
 */
import { vi } from 'vitest';

export class FakeAudioNode {
  readonly outputs = new Set<unknown>();
  readonly numberOfInputs: number = 1;
  readonly numberOfOutputs: number = 1;
  channelCount = 2;
  channelCountMode = 'max';
  channelInterpretation = 'speakers';
  constructor(readonly context: FakeContext) {}
  connect(to: unknown) {
    this.outputs.add(to);
    return to;
  }
  disconnect() {
    this.outputs.clear();
  }
  addEventListener() {}
  removeEventListener() {}
}

class FakeAudioParam {
  value: number;
  /** The ramps it was given: [value, time]. */
  readonly ramps: [number, number][] = [];
  /** The values it was given for a time, in the order of their times. */
  steps: { value: number; time: number }[] = [];
  readonly defaultValue: number;
  readonly minValue = -3.4e38;
  readonly maxValue = 3.4e38;
  readonly automationRate = 'a-rate';
  constructor(
    readonly context: FakeContext,
    value = 0
  ) {
    this.value = value;
    this.defaultValue = value;
  }
  setValueAtTime(value: number, when: number) {
    // One that is past acts now, as in a browser.
    const time = Math.max(when, this.context.currentTime);
    const before = this.steps.filter((step) => step.time <= time);
    this.steps = [...before, { value, time }, ...this.steps.filter((step) => step.time > time)];
    return this;
  }
  /** What it is at `time`, by the values it was given for a time alone. */
  valueAt(time: number) {
    return this.steps.filter((step) => step.time <= time).pop()?.value ?? this.value;
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.ramps.push([value, time]);
    return this;
  }
  exponentialRampToValueAtTime() {
    return this;
  }
  setTargetAtTime() {
    return this;
  }
  setValueCurveAtTime() {
    return this;
  }
  cancelScheduledValues(from: number) {
    this.steps = this.steps.filter((step) => step.time < from);
    return this;
  }
}

/** A buffer source that was started: `stop` is when it was last told to stop. */
export interface StartedSource {
  buffer: unknown;
  when: number;
  offset: number;
  duration: number;
  stop: number;
  /** The time of the context when it was started. */
  startedAt: number;
  /** The gain node it goes through. */
  gain: FakeAudioNode & { gain: FakeAudioParam };
  onended(): void;
}

export class FakeContext {
  currentTime = 0;
  state = 'running';
  readonly sampleRate = 48000;
  readonly baseLatency = 0;
  readonly outputLatency = 0;
  readonly sources: StartedSource[] = [];
  readonly destination = new FakeAudioNode(this);
  readonly listener = Object.fromEntries(
    [
      'positionX',
      'positionY',
      'positionZ',
      'forwardX',
      'forwardY',
      'forwardZ',
      'upX',
      'upY',
      'upZ',
    ].map((name) => [name, new FakeAudioParam(this)])
  );
  private node(params: Record<string, number> = {}, methods: object = {}): never {
    const values = Object.entries(params).map(([name, value]) => [
      name,
      new FakeAudioParam(this, value),
    ]);
    return Object.assign(new FakeAudioNode(this), Object.fromEntries(values), methods) as never;
  }
  addEventListener() {}
  removeEventListener() {}
  resume = async () => {};
  suspend = async () => {};
  close = async () => {};
  createGain = () => this.node({ gain: 1 });
  createBiquadFilter = () => this.node({ frequency: 350, detune: 0, Q: 1, gain: 0 });
  createOscillator = () =>
    this.node({ frequency: 440, detune: 0 }, { start() {}, stop() {}, setPeriodicWave() {} });
  createPeriodicWave = () => ({});
  createConstantSource = () => this.node({ offset: 1 }, { start() {}, stop() {}, onended: null });
  createStereoPanner = () => this.node({ pan: 0 });
  createChannelSplitter = () => this.node();
  createChannelMerger = () => this.node();
  createWaveShaper = () => this.node({}, { curve: null, oversample: 'none' });
  createBuffer = (numberOfChannels: number, length: number, sampleRate: number) => {
    const channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
    return {
      numberOfChannels,
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: (channel: number) => channels[channel],
    };
  };
  createBufferSource = () => {
    let started: StartedSource | undefined;
    const node: FakeAudioNode & { buffer: unknown; onended: (() => void) | null } = this.node(
      { playbackRate: 1, detune: 0 },
      {
        buffer: null,
        onended: null,
        start: (when = 0, offset = 0, duration = Infinity) => {
          const { buffer } = node;
          const [gain] = node.outputs as Set<StartedSource['gain']>;
          const onended = () => node.onended?.();
          const startedAt = this.currentTime;
          started = { buffer, when, offset, duration, stop: Infinity, startedAt, gain, onended };
          this.sources.push(started);
        },
        stop: (when = 0) => {
          // One that has ended stays ended.
          if (started && started.stop > this.currentTime) {
            started.stop = Math.max(when, this.currentTime);
          }
        },
      }
    );
    return node;
  };
}

Object.assign(globalThis, {
  window: globalThis,
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  AudioNode: FakeAudioNode,
  AudioParam: FakeAudioParam,
  AudioListener: class {
    get positionX() {
      return undefined;
    }
  },
  AudioContext: FakeContext,
  BaseAudioContext: FakeContext,
  OfflineAudioContext: class extends FakeContext {},
});
vi.stubGlobal('isSecureContext', true);

/**
 * Tone's clock updates about every 50 ms. In a browser the time then is that of
 * a whole block of 128 samples; a round 0.05 would put many beats exactly on an
 * update, where Tone calls their events twice.
 */
export const UPDATE_SECONDS = (19 * 128) / 48000;
