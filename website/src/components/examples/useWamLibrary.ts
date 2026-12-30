/** The community plugin library of the WAM effects page: fetched on request, with what each plugin can be used for. */

import { useCallback, useState } from 'react';
import { fetchWamLibrary, fetchWamDescriptor, type WamLibraryEntry } from '@dawcore/wam';

const COMMUNITY_MANIFEST = 'https://www.webaudiomodules.com/community/plugins.json';
const COMMUNITY_BASE = 'https://www.webaudiomodules.com/community/plugins/';

interface LibraryPlugin extends WamLibraryEntry {
  insertable: boolean;
  // Set only when NOT insertable, so the card can render a specific reason
  // instead of the generic "no audio I/O" note.
  nonInsertableReason?: 'legacy-wam1' | 'no-audio-io';
}

type LibraryStatus = 'idle' | 'loading' | 'ready' | 'error';

export function useWamLibrary() {
  const [plugins, setPlugins] = useState<LibraryPlugin[]>([]);
  const [status, setStatus] = useState<LibraryStatus>('idle');

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const { entries } = await fetchWamLibrary(COMMUNITY_MANIFEST, { baseUrl: COMMUNITY_BASE });
      const withDescriptors = await Promise.all(
        entries.map(async (entry) => {
          const descriptor = await fetchWamDescriptor(entry.url);
          // A declared apiVersion starting with "1" positively identifies a
          // legacy WAM 1.0 build — reject regardless of audio-I/O flags. The
          // SDK only stamps apiVersion on the RUNTIME instance descriptor, so
          // an absent field here is NOT a signal of 1.0 — most WAM 2.0 SDK
          // builds simply omit it from the static descriptor.json.
          if (descriptor?.apiVersion?.startsWith('1')) {
            return { ...entry, insertable: false, nonInsertableReason: 'legacy-wam1' as const };
          }
          // Absent flags != false: the SDK runtime-defaults audio I/O to true.
          const audioIO =
            descriptor !== null
              ? descriptor.hasAudioInput !== false && descriptor.hasAudioOutput !== false
              : (entry.category ?? []).some((c) => c.toLowerCase() === 'effect');
          return {
            ...entry,
            insertable: audioIO,
            nonInsertableReason: audioIO ? undefined : ('no-audio-io' as const),
          };
        })
      );
      setPlugins(withDescriptors);
      setStatus('ready');
    } catch (err) {
      console.warn(
        '[wam-example] library fetch failed: ' + (err instanceof Error ? err.message : String(err))
      );
      setStatus('error');
    }
  }, []);

  return { plugins, status, load };
}
