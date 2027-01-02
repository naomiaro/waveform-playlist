// `@dawcore/spectrogram`'s orchestrator with a worker that never answers, for tests
// that run the editor's spectrogram registration under happy-dom (which has no
// Worker). A record says what it holds, whose audio went to the worker, and each
// release of a clip it does not hold, which it warns about ("unknown clip"). Use it
// from a `vi.mock` factory, with a record made by `vi.hoisted`:
//
//   const orchestrator = vi.hoisted(...);
//   vi.mock('@dawcore/spectrogram', async (importActual) =>
//     (await import('./helpers/stand-in-orchestrator')).withStandInOrchestrator(
//       await importActual(), orchestrator));
import type {
  ClipRegistration,
  SpectrogramOrchestratorOptions,
  SpectrogramTrackSettings,
} from '@dawcore/spectrogram';

export interface OrchestratorRecord {
  held: Map<string, ClipRegistration>;
  /** The clips whose audio was sent: not those that another clip's audio served. */
  registered: string[];
  released: string[];
  unknown: string[];
  /** The settings each track has; a record without it keeps none. */
  settings?: Map<string, SpectrogramTrackSettings>;
}

/** Empties a record between tests. */
export function resetOrchestratorRecord(record: OrchestratorRecord): void {
  record.held.clear();
  record.registered.length = 0;
  record.released.length = 0;
  record.unknown.length = 0;
  record.settings?.clear();
}

/** The module with its `SpectrogramOrchestrator` replaced by one that keeps the record. */
export function withStandInOrchestrator<M extends typeof import('@dawcore/spectrogram')>(
  actual: M,
  record: OrchestratorRecord
): M {
  const none = () => {};
  class StandInOrchestrator extends actual.SpectrogramOrchestrator {
    private readonly sent: { count: number };
    constructor(options: SpectrogramOrchestratorOptions) {
      const sent = { count: 0 };
      const worker = {
        postMessage: ({ type }: { type: string }) => {
          if (type === 'register-audio-data') sent.count++;
        },
        terminate: none,
        addEventListener: none,
        removeEventListener: none,
      } as unknown as Worker;
      super({ ...options, workerFactory: () => worker, workerPoolSize: 1 });
      this.sent = sent;
    }
    registerClip(reg: ClipRegistration) {
      const before = this.sent.count;
      super.registerClip(reg);
      record.held.set(reg.clipId, reg);
      if (this.sent.count > before) record.registered.push(reg.clipId);
    }
    unregisterClip(clipId: string) {
      if (this.registeredClipIds().includes(clipId)) record.released.push(clipId);
      else record.unknown.push(clipId);
      record.held.delete(clipId);
      super.unregisterClip(clipId);
    }
    setTrackSettings(trackId: string, settings: SpectrogramTrackSettings | null) {
      if (settings) record.settings?.set(trackId, settings);
      else record.settings?.delete(trackId);
      super.setTrackSettings(trackId, settings);
    }
    dispose() {
      // The clips of this one, not another editor's.
      for (const clipId of this.registeredClipIds()) record.held.delete(clipId);
      record.settings?.clear();
      super.dispose();
    }
  }
  return { ...actual, SpectrogramOrchestrator: StandInOrchestrator };
}
