const PREFIX = '[waveform-playlist] ';

/** A position this much off the audio clock has moved against it: far more than a rounding. */
const MOVED_SECONDS = 0.001;
/** The audio clock moves on while it is read; the next try nearly always agrees. */
const CLOCK_READINGS = 10;

/** Payload of a `wam-transport` event, per the WAM 2.0 host conventions. */
export interface WamTransportData {
  playing: boolean;
  tempo: number;
  timeSigNumerator: number;
  timeSigDenominator: number;
  currentBar: number;
  /** AudioContext time at which the current bar began. */
  currentBarStarted: number;
}

/**
 * Structural view of @dawcore/transport's Transport — only the read-only
 * query/event surface the bridge needs. The transport package stays
 * plugin-free; this bridge reads from it.
 */
export interface TransportQueryLike {
  readonly audioContext: { readonly currentTime: number };
  isPlaying(): boolean;
  getCurrentTime(): number;
  getTempo(atTick?: number): number;
  getMeter(atTick?: number): { numerator: number; denominator: number };
  timeToTick(seconds: number): number;
  tickToTime(tick: number): number;
  tickToBar(tick: number): number;
  barToTick(bar: number): number;
  on(event: string, cb: () => void): void;
  off(event: string, cb: () => void): void;
}

/** The slice of a WamNode the bridge schedules events on. Optional because
 *  the loader's structural WamPluginAudioNode can't require it. */
export interface WamTransportNode {
  scheduleEvents?(...events: Array<{ type: string; time: number; data: WamTransportData }>): void;
}

/** In seconds: the transport's position, and the audio clock at it. */
interface Reading {
  readonly seconds: number;
  readonly now: number;
}

export interface WamTransportBridge {
  /** Push the current transport state to one node (e.g. a plugin added mid-playback). */
  notifyNodeAdded(node: WamTransportNode): void;
  /** Push the current transport state to all nodes. */
  broadcastNow(): void;
  dispose(): void;
}

/**
 * Broadcasts `wam-transport` events to all live plugin nodes so tempo-synced
 * effects (delays, LFOs, arpeggiators) lock to the timeline.
 *
 * Rebroadcast triggers: play, pause, stop, seek, discontinuity, tempochange,
 * meterchange — plus the transport's `tick` event (one per Worker-driven
 * scheduler tick while playing), on which the bridge rebroadcasts when the
 * playhead crossed a tempo/meter map boundary (variable-tempo sessions emit
 * no event for that) or moved against the audio clock, which no event tells
 * either: a loop wrap, heard as the position going back, and the beginning of
 * a play, whose position rests for the first milliseconds. Nothing here
 * uses requestAnimationFrame: rAF stops in a hidden tab while the transport
 * keeps playing (#645).
 */
export function createWamTransportBridge(
  transport: TransportQueryLike,
  getPluginNodes: () => WamTransportNode[]
): WamTransportBridge {
  let disposed = false;
  /** The audio-clock time of position 0, as last told to the plugins. */
  let lastOrigin = NaN;
  let lastTempo: number | null = null;
  let lastNumerator: number | null = null;
  let lastDenominator: number | null = null;

  /** The position and the audio clock of one moment. */
  const read = (): Reading => {
    let now = transport.audioContext.currentTime;
    for (let n = 1; ; n++) {
      const seconds = transport.getCurrentTime();
      const after = transport.audioContext.currentTime;
      if (after === now || n === CLOCK_READINGS) return { seconds, now: after };
      now = after;
    }
  };

  const computeData = ({ seconds, now }: Reading): WamTransportData => {
    const tick = transport.timeToTick(seconds);
    const tempo = transport.getTempo(tick);
    const meter = transport.getMeter(tick);
    const currentBar = transport.tickToBar(tick);
    const barStartSeconds = transport.tickToTime(transport.barToTick(currentBar));
    return {
      playing: transport.isPlaying(),
      tempo,
      timeSigNumerator: meter.numerator,
      timeSigDenominator: meter.denominator,
      currentBar,
      currentBarStarted: now - (seconds - barStartSeconds),
    };
  };

  const send = (node: WamTransportNode, data: WamTransportData): void => {
    try {
      node.scheduleEvents?.({
        type: 'wam-transport',
        time: transport.audioContext.currentTime,
        data,
      });
    } catch (err) {
      console.warn(PREFIX + 'wam-transport broadcast failed for a plugin node: ' + String(err));
    }
  };

  const broadcast = (): void => {
    const reading = read();
    lastOrigin = reading.now - reading.seconds;
    const data = computeData(reading);
    lastTempo = data.tempo;
    lastNumerator = data.timeSigNumerator;
    lastDenominator = data.timeSigDenominator;
    for (const node of getPluginNodes()) {
      send(node, data);
    }
  };

  // Per scheduler tick: catches what fires no transport event during playback.
  // A tick can arrive after stop (one was in flight), so the playing check stays.
  const onTick = (): void => {
    if (disposed || !transport.isPlaying()) return;
    const { seconds, now } = read();
    const hasMoved = Math.abs(now - seconds - lastOrigin) > MOVED_SECONDS;
    const tick = transport.timeToTick(seconds);
    const tempo = transport.getTempo(tick);
    const meter = transport.getMeter(tick);
    if (
      hasMoved ||
      tempo !== lastTempo ||
      meter.numerator !== lastNumerator ||
      meter.denominator !== lastDenominator
    ) {
      broadcast();
    }
  };

  const onChange = (): void => {
    broadcast();
  };

  const subscriptions: ReadonlyArray<[string, () => void]> = [
    ['play', onChange],
    ['pause', onChange],
    ['stop', onChange],
    ['seek', onChange],
    ['discontinuity', onChange],
    ['tempochange', onChange],
    ['meterchange', onChange],
    ['tick', onTick],
  ];
  for (const [event, cb] of subscriptions) {
    transport.on(event, cb);
  }

  // The bridge is created lazily (first plugin added) — if playback already
  // started, the play event that would have synced the plugins has passed.
  if (transport.isPlaying()) {
    broadcast();
  }

  return {
    notifyNodeAdded(node: WamTransportNode): void {
      if (disposed) return;
      send(node, computeData(read()));
    },
    broadcastNow(): void {
      if (disposed) return;
      broadcast();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const [event, cb] of subscriptions) {
        transport.off(event, cb);
      }
    },
  };
}
