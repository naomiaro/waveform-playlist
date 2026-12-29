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
import type { ClipRegistration, SpectrogramTrackSettings } from '@dawcore/spectrogram';

export interface OrchestratorRecord {
  held: Map<string, ClipRegistration>;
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

/** The module with its `SpectrogramOrchestrator` replaced by the stand-in. */
export function withStandInOrchestrator<M extends object>(
  actual: M,
  record: OrchestratorRecord
): M {
  class StandInOrchestrator {
    /** The clips this instance registered: `dispose` drops these, not another editor's. */
    private readonly own = new Set<string>();
    registerClip(reg: ClipRegistration) {
      this.own.add(reg.clipId);
      record.held.set(reg.clipId, reg);
      record.registered.push(reg.clipId);
    }
    setClipPart(clipId: string, part: Pick<ClipRegistration, 'offsetSamples' | 'durationSamples'>) {
      const reg = record.held.get(clipId);
      if (reg) record.held.set(clipId, { ...reg, ...part });
      else record.unknown.push(clipId);
    }
    unregisterClip(clipId: string) {
      this.own.delete(clipId);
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
    setTrackSettings(trackId: string, settings: SpectrogramTrackSettings | null) {
      if (settings) record.settings?.set(trackId, settings);
      else record.settings?.delete(trackId);
    }
    setViewport() {}
    setDevicePixelRatio() {}
    dispose() {
      for (const clipId of this.own) record.held.delete(clipId);
      this.own.clear();
      record.settings?.clear();
    }
    addEventListener() {}
    removeEventListener() {}
  }
  return { ...actual, SpectrogramOrchestrator: StandInOrchestrator };
}
