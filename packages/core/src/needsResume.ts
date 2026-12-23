/**
 * Whether an audio context has to be resumed before it is heard. `suspended`
 * is not the only such state: WebKit's is `interrupted` before a click, and
 * while the system has taken the audio away. A closed one cannot be resumed.
 */
export function needsResume({ state }: { readonly state: string }): boolean {
  return state !== 'running' && state !== 'closed';
}
