// A stand-in for `@dawcore/spectrogram`'s orchestrator, for tests that run
// the editor's spectrogram registration under happy-dom (which has no
// Worker for the real one's pool). It keeps the registrations it holds and
// records a release of a clip it does not hold, as the real one warns about
// it ("unknown clip"). Use it from a `vi.mock` factory, with a record made by
// `vi.hoisted(spectrogramRecord)`:
//
//   const orchestrator = vi.hoisted(...);
//   vi.mock('@dawcore/spectrogram', async (importActual) =>
//     (await import('./helpers/stand-in-orchestrator')).withStandInOrchestrator(
//       await importActual(), orchestrator));
import type { ClipRegistration } from '@dawcore/spectrogram';

export interface OrchestratorRecord {
  held: Map<string, ClipRegistration>;
  registered: string[];
  released: string[];
  unknown: string[];
}

/** Empties a record between tests. */
export function resetOrchestratorRecord(record: OrchestratorRecord): void {
  record.held.clear();
  record.registered.length = 0;
  record.released.length = 0;
  record.unknown.length = 0;
}

/** The module with its `SpectrogramOrchestrator` replaced by the stand-in. */
export function withStandInOrchestrator<M extends object>(
  actual: M,
  record: OrchestratorRecord
): M {
  class StandInOrchestrator {
    registerClip(reg: ClipRegistration) {
      record.held.set(reg.clipId, reg);
      record.registered.push(reg.clipId);
    }
    unregisterClip(clipId: string) {
      if (!record.held.delete(clipId)) {
        record.unknown.push(clipId);
        return;
      }
      record.released.push(clipId);
    }
    registerCanvas() {}
    unregisterCanvas() {}
    setConfig() {}
    setColorMap() {}
    setViewport() {}
    setDevicePixelRatio() {}
    dispose() {
      record.held.clear();
    }
    addEventListener() {}
    removeEventListener() {}
  }
  return { ...actual, SpectrogramOrchestrator: StandInOrchestrator };
}
