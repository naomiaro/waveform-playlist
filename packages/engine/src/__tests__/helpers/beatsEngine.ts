import { EditorEngine } from '../../EditorEngine';
import type { EditorEngineOptions } from '../../types';

/** An engine whose audio is in beats: every clip follows the tempo. */
export class BeatsEngine extends EditorEngine {
  constructor(options: EditorEngineOptions = {}) {
    super({ audioTimebase: 'beats', ...options });
  }
}
