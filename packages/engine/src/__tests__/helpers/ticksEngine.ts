import { EditorEngine } from '../../EditorEngine';
import type { EditorEngineOptions } from '../../types';

/** An engine whose audio is in ticks: every clip follows the tempo. */
export class TicksEngine extends EditorEngine {
  constructor(options: EditorEngineOptions = {}) {
    super({ audioTimebase: 'ticks', ...options });
  }
}
