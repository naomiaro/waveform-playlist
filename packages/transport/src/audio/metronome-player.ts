import type { Tick, SchedulerEvent, SchedulerListener } from '../types';
import type { TempoMap } from '@waveform-playlist/core';
import { MeterMap } from '../timeline/meter-map';

/** Context times closer than this are one: a rounding apart, far less than a sample. */
const SAME_TIME = 1e-6;

export interface MetronomeEvent extends SchedulerEvent {
  isAccent: boolean;
  buffer: AudioBuffer;
}

export class MetronomePlayer implements SchedulerListener<MetronomeEvent> {
  private _audioContext: AudioContext;
  private _tempoMap: TempoMap;
  private _meterMap: MeterMap;
  private _destination: AudioNode;
  private _toAudioTime: (transportTime: number) => number;
  private _enabled = false;
  private _accentBuffer: AudioBuffer | null = null;
  private _normalBuffer: AudioBuffer | null = null;
  /** Each click that is scheduled or sounds, with its tick and its context time. */
  private _activeSources: Map<AudioBufferSourceNode, { tick: Tick; startsAt: number }> = new Map();

  constructor(
    audioContext: AudioContext,
    tempoMap: TempoMap,
    meterMap: MeterMap,
    destination: AudioNode,
    toAudioTime: (transportTime: number) => number
  ) {
    this._audioContext = audioContext;
    this._tempoMap = tempoMap;
    this._meterMap = meterMap;
    this._destination = destination;
    this._toAudioTime = toAudioTime;
  }

  /** Swap in a new (immutable) TempoMap (Transport does this on every tempo edit). */
  setTempoMap(tempoMap: TempoMap): void {
    this._tempoMap = tempoMap;
  }

  setEnabled(enabled: boolean): void {
    this._enabled = enabled;
    if (!enabled) {
      this.silence();
    }
  }

  setClickSounds(accent: AudioBuffer, normal: AudioBuffer): void {
    this._accentBuffer = accent;
    this._normalBuffer = normal;
  }

  generate(fromTick: Tick, toTick: Tick): MetronomeEvent[] {
    if (!this._enabled || !this._accentBuffer || !this._normalBuffer) {
      return [];
    }

    const events: MetronomeEvent[] = [];

    // Snap to first beat: align to beat grid anchored at the active meter entry
    let entry = this._meterMap.getEntryAt(fromTick);
    let beatSize = this._meterMap.ticksPerBeat(fromTick);
    const tickIntoSection = fromTick - entry.tick;
    let tick = entry.tick + Math.ceil(tickIntoSection / beatSize) * beatSize;

    while (tick < toTick) {
      const tickPos = tick as Tick;
      // Re-snap at meter boundaries
      const currentEntry = this._meterMap.getEntryAt(tickPos);
      if (currentEntry.tick !== entry.tick) {
        entry = currentEntry;
        beatSize = this._meterMap.ticksPerBeat(tickPos);
      }

      const isAccent = this._meterMap.isBarBoundary(tickPos);

      events.push({
        tick: tickPos,
        isAccent,
        buffer: isAccent ? this._accentBuffer : this._normalBuffer,
      });

      beatSize = this._meterMap.ticksPerBeat(tickPos);
      tick += beatSize;
    }

    return events;
  }

  consume(event: MetronomeEvent): void {
    const when = this._toAudioTime(this._tempoMap.ticksToSeconds(event.tick));
    // A click whose time is over (the timer was held up) is dropped: the ones
    // missed would all sound together now.
    if (when + event.buffer.duration <= this._audioContext.currentTime) return;

    const source = this._audioContext.createBufferSource();
    source.buffer = event.buffer;
    source.connect(this._destination);

    this._activeSources.set(source, { tick: event.tick, startsAt: when });
    source.addEventListener('ended', () => {
      this._activeSources.delete(source);
      try {
        source.disconnect();
      } catch (err) {
        console.warn(
          '[waveform-playlist] MetronomePlayer: error disconnecting source:',
          String(err)
        );
      }
    });

    source.start(when);
  }

  onPositionJump(_newTick: Tick): void {
    // Don't silence — clicks are short one-shots that finish naturally.
    // Calling silence() here kills clicks scheduled in the lookahead window
    // that haven't played yet, causing the last beat before a loop wrap
    // to be cut off.
  }

  /** Drops the clicks at `tick` or later: the scheduler's cursor has gone back
   *  there, and finds them again if playback gets that far. */
  dropFrom(tick: Tick): void {
    for (const [source, click] of this._activeSources) {
      if (click.tick >= tick) this._silenceSource(source);
    }
  }

  /**
   * Drops the clicks of the passes after the loop's wrap at the context time `when`.
   * @internal
   */
  undoJump(when: number): void {
    for (const [source, { startsAt }] of this._activeSources) {
      if (startsAt > when - SAME_TIME) this._silenceSource(source);
    }
  }

  silence(): void {
    for (const source of this._activeSources.keys()) this._silenceSource(source);
  }

  private _silenceSource(source: AudioBufferSourceNode): void {
    try {
      source.stop();
    } catch (err) {
      console.warn('[waveform-playlist] MetronomePlayer: error stopping source:', String(err));
    }
    try {
      source.disconnect();
    } catch (err) {
      console.warn('[waveform-playlist] MetronomePlayer: error disconnecting:', String(err));
    }
    this._activeSources.delete(source);
  }
}
