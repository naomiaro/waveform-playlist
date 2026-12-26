import { GivenLatencies } from '@waveform-playlist/core';
import type {
  LatencyOptions,
  MusicalTime,
  PanLaw,
  PlayoutTrack,
  TrackId,
} from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';
import { Transport } from './transport';
import type { Tick, TransportOptions, CountInMode } from './types';

/** The transport's options, and the latencies the app measured. */
export interface NativePlayoutAdapterOptions extends TransportOptions, LatencyOptions {}

export class NativePlayoutAdapter implements PlayoutAdapter {
  private _transport: Transport;
  private _audioContext: AudioContext;
  private readonly _latencies: GivenLatencies;

  private _onPlaybackEnded: (() => void) | null = null;
  private _onMusicalTimeChange: (() => void) | null = null;

  constructor(audioContext: AudioContext, options?: NativePlayoutAdapterOptions) {
    this._audioContext = audioContext;
    this._latencies = new GivenLatencies('NativePlayoutAdapter', options);
    this._transport = new Transport(audioContext, options);
    // Bounded playback (#608 parity): the transport emits 'ended' (then 'stop')
    // when play(start, end) reaches end inside its timer tick. Only that
    // reaches the engine's onPlaybackEnded hook — a stop() the consumer
    // issues, through this adapter OR directly on adapter.transport, is not
    // a completion and the engine must not treat it as one.
    this._transport.on('ended', () => this._onPlaybackEnded?.());
    // Every change, also one the app makes on `adapter.transport`.
    this._transport.on('tempochange', () => this._onMusicalTimeChange?.());
    this._transport.on('meterchange', () => this._onMusicalTimeChange?.());
  }

  get audioContext(): AudioContext {
    return this._audioContext;
  }

  get ppqn(): number {
    return this._transport.ppqn;
  }

  /** The output latency the app gave, in seconds; set it at any time, also
   *  while playing. `undefined`: the engine uses what the context reports. */
  get outputLatency(): number | undefined {
    return this._latencies.outputLatency;
  }

  set outputLatency(seconds: number | undefined) {
    this._latencies.outputLatency = seconds;
  }

  /** The round trip the app measured, in seconds, for the takes whose
   *  playback begins after it is set. `undefined`: a take skips the output latency. */
  get roundTripLatency(): number | undefined {
    return this._latencies.roundTripLatency;
  }

  set roundTripLatency(seconds: number | undefined) {
    this._latencies.roundTripLatency = seconds;
  }

  get transport(): Transport {
    return this._transport;
  }

  async init(): Promise<void> {
    if (this._audioContext.state === 'closed') {
      throw new Error('[waveform-playlist] Cannot init: AudioContext is closed');
    }
    // Not only `suspended`: WebKit says `interrupted`, before a gesture too.
    if (this._audioContext.state !== 'running') {
      await this._audioContext.resume();
      // Safari's audio thread may not be ready to output audio immediately
      // after resume() resolves. Wait for currentTime to advance past the
      // output latency, indicating the hardware pipeline is warm.
      // Minimum warmup ensures the audio thread has time to spin up even
      // when outputLatency reports 0 (Chrome on low-latency hardware).
      const MIN_WARMUP = 0.02; // 20ms
      const warmupTarget = Math.max(MIN_WARMUP, this._audioContext.outputLatency ?? MIN_WARMUP);
      if (this._audioContext.currentTime < warmupTarget) {
        const MAX_WARMUP_MS = 2000;
        const WARMUP_POLL_MS = 16;
        await new Promise<void>((resolve, reject) => {
          const startMs = performance.now();
          const check = () => {
            if (this._audioContext.currentTime >= warmupTarget) {
              resolve();
            } else if (this._audioContext.state === 'closed') {
              // Same outcome as a context that was already closed at entry:
              // nothing can play, so init() must not succeed.
              reject(
                new Error('[waveform-playlist] Cannot init: AudioContext closed during warmup')
              );
            } else if (performance.now() - startMs > MAX_WARMUP_MS) {
              console.warn(
                '[waveform-playlist] AudioContext warmup timed out' +
                  ' (currentTime=' +
                  this._audioContext.currentTime +
                  ', target=' +
                  warmupTarget +
                  ', state=' +
                  this._audioContext.state +
                  '). Proceeding without warmup.'
              );
              resolve();
            } else {
              // setTimeout, not rAF: rAF freezes in a hidden tab and would
              // hang init() (and its 2 s timeout) until the tab is shown.
              setTimeout(check, WARMUP_POLL_MS);
            }
          };
          setTimeout(check, WARMUP_POLL_MS);
        });
      }
    }
  }

  setTracks(tracks: readonly PlayoutTrack[]): void {
    this._transport.setTracks(tracks);
  }

  addTrack(track: PlayoutTrack): void {
    this._transport.addTrack(track);
  }

  removeTrack(trackId: TrackId): void {
    this._transport.removeTrack(trackId);
  }

  updateTrack(trackId: TrackId, track: PlayoutTrack): void {
    this._transport.updateTrack(trackId, track);
  }

  play(startTime: number, endTime?: number): void {
    this._transport.play(startTime, endTime);
  }

  /** Moves the end of the play that runs, without a restart or a count-in
   *  (engine `PlayoutAdapter.setPlayEnd`). */
  setPlayEnd(endTime?: number): void {
    this._transport.setPlayEnd(endTime);
  }

  pause(): void {
    this._transport.pause();
  }

  stop(): void {
    this._transport.stop();
  }

  /** Engine hook: adapter-initiated completion of a bounded play(start, end)
   *  (the transport's `ended` event). Never fired for a consumer
   *  stop()/pause()/seek()/dispose(), whether issued through this adapter or
   *  directly on `adapter.transport`. */
  onPlaybackEnded(callback: (() => void) | null): void {
    this._onPlaybackEnded = callback;
  }

  seek(time: number): void {
    this._transport.seek(time);
  }

  getCurrentTime(): number {
    return this._transport.getCurrentTime();
  }

  isPlaying(): boolean {
    return this._transport.isPlaying();
  }

  setMasterVolume(volume: number): void {
    this._transport.setMasterVolume(volume);
  }

  setTrackVolume(trackId: TrackId, volume: number): void {
    this._transport.setTrackVolume(trackId, volume);
  }

  setTrackMute(trackId: TrackId, muted: boolean): void {
    this._transport.setTrackMute(trackId, muted);
  }

  setTrackSolo(trackId: TrackId, soloed: boolean): void {
    this._transport.setTrackSolo(trackId, soloed);
  }

  setTrackPan(trackId: TrackId, pan: number): void {
    this._transport.setTrackPan(trackId, pan);
  }

  setTrackPanLaw(trackId: TrackId, panLaw: PanLaw): void {
    this._transport.setTrackPanLaw(trackId, panLaw);
  }

  setLoop(enabled: boolean, start: number, end: number): void {
    // Transport.setLoopSeconds throws on an empty or inverted enabled range.
    // The engine legitimately reaches here with one: EditorEngine starts with
    // loopStart = loopEnd = 0 and forwards setLoopEnabled(true) before any
    // region is chosen, and its own play() path already treats a region the
    // playhead can't loop in as disabled. Mirror that here rather than throw
    // into a UI toggle. Non-finite values are a programming error and still
    // propagate.
    // Decide in TICKS, the unit the transport validates in: a region that is
    // non-empty in seconds but shorter than one tick (a 1-px loop selection at
    // high zoom) would otherwise pass here and throw inside the transport.
    const finite = Number.isFinite(start) && Number.isFinite(end);
    const degenerate =
      enabled && finite && this._transport.timeToTick(start) >= this._transport.timeToTick(end);
    if (degenerate && !(start === 0 && end === 0)) {
      // The engine's initial (0, 0) region is normal state before a region
      // is chosen; anything else degenerate is a user- or caller-produced
      // region the UI will show as looping while nothing loops — say so.
      const why =
        start > end
          ? 'inverted loop region (' + start + ' > ' + end + ')'
          : start === end
            ? 'empty loop region (' + start + ')'
            : 'loop region (' + start + ', ' + end + ') is shorter than one tick';
      console.warn('[waveform-playlist] NativePlayoutAdapter.setLoop: ' + why + ' — loop disabled');
    }
    this._transport.setLoopSeconds(enabled && !degenerate, start, end);
  }

  setCountIn(enabled: boolean): void {
    this._transport.setCountIn(enabled);
  }

  setCountInBars(bars: number): void {
    this._transport.setCountInBars(bars);
  }

  setCountInMode(mode: CountInMode): void {
    this._transport.setCountInMode(mode);
  }

  setRecording(recording: boolean): void {
    this._transport.setRecording(recording);
  }

  isCountingIn(): boolean {
    return this._transport.isCountingIn();
  }

  setTempo(bpm: number, atTick?: number): boolean {
    return this._transport.setTempo(bpm, atTick !== undefined ? (atTick as Tick) : undefined);
  }

  setMeter(numerator: number, denominator: number, atTick?: number): void {
    this._transport.setMeter(
      numerator,
      denominator,
      atTick !== undefined ? (atTick as Tick) : undefined
    );
  }

  /** Every tempo and time signature that was set, for the adapter of the next
   *  engine (engine `PlayoutAdapter.musicalTime`). */
  get musicalTime(): MusicalTime {
    return this._transport.musicalTime;
  }

  set musicalTime(time: MusicalTime) {
    this._transport.musicalTime = time;
  }

  /** The engine hears here that the tempo or a time signature changed (engine
   *  `PlayoutAdapter.onMusicalTimeChange`). */
  onMusicalTimeChange(callback: (() => void) | null): void {
    this._onMusicalTimeChange = callback;
  }

  ticksToSeconds(tick: number): number {
    return this._transport.tickToTime(tick);
  }

  /** `ticksToSeconds` as it would be after `setTempo(bpm, atTick)` (engine `PlayoutAdapter.previewTempo`). */
  previewTempo(bpm: number, atTick?: number): (tick: number) => number {
    return this._transport.tickToTimeWithTempo(
      bpm,
      atTick !== undefined ? (atTick as Tick) : undefined
    );
  }

  secondsToTicks(seconds: number): number {
    return this._transport.timeToTick(seconds) as number;
  }

  /** Fractional tick position (engine `PlayoutAdapter.secondsToTicksExact`). */
  secondsToTicksExact(seconds: number): number {
    return this._transport.timeToTickExact(seconds);
  }

  get masterOutputNode(): AudioNode {
    return this._transport.masterOutputNode;
  }

  dispose(): void {
    this._onPlaybackEnded = null;
    this._onMusicalTimeChange = null;
    this._transport.dispose();
  }
}
