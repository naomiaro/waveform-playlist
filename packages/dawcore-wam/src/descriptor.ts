// WamManifestFetch is the package's shared structural fetch boundary
// (a (url) => Promise of a structural Response view) — same injectable shape
// as fetchWamLibrary, deliberately reused rather than redefined.
import { refuseSignalAsOptions } from '@waveform-playlist/core';
import { assertStallTimeout, callFetch, defaultFetch, type WamManifestFetch } from './library';

/**
 * Capability flags from a plugin's static `descriptor.json`. Fields present
 * only when the file provides them as booleans. An absent flag means the
 * file omitted it, NOT that the capability is missing — the WAM SDK defaults
 * `hasAudioInput`/`hasAudioOutput` to `true` at runtime, so gate on explicit
 * denial (`!== false`), never on presence (`=== true`).
 *
 * `apiVersion` is asymmetric: the WAM SDK only stamps it on the RUNTIME
 * instance descriptor, not consistently on the static file, so a static
 * probe can only *positively* identify WAM 1.0 builds (a declared value
 * starting with `"1"`). An absent `apiVersion` does NOT mean 1.0 — most
 * WAM 2.0 SDK builds simply omit it from `descriptor.json`. Callers must
 * treat `apiVersion?.startsWith('1')` as the only rejection signal and
 * absence as insertable; `createWamInstance` remains authoritative at load
 * time regardless.
 */
export interface WamDescriptorInfo {
  readonly apiVersion?: string;
  readonly hasAudioInput?: boolean;
  readonly hasAudioOutput?: boolean;
  readonly hasMidiInput?: boolean;
  readonly hasMidiOutput?: boolean;
  readonly isInstrument?: boolean;
}

export interface FetchWamDescriptorOptions {
  /** A fetch of the app's own; the default is the global `fetch` with a stall limit. */
  fetchFn?: WamManifestFetch;
  /** Aborts the fetch; the call rejects with the signal's `reason` (not `null`). */
  signal?: AbortSignal;
  /**
   * How long the default fetch may go without receiving data, in
   * milliseconds (default 30000; `Infinity` for no limit). A descriptor that
   * stalls gives `null`, as any descriptor that cannot be read. Not applied
   * to a `fetchFn` of your own. A value that is not a number above 0 throws
   * (`TypeError`, or `RangeError` for 0 or less).
   */
  stallTimeout?: number;
}

/**
 * Best-effort probe of the static `descriptor.json` that WAM SDK builds ship
 * next to the plugin module (`.../plugin/index.js` → `.../plugin/descriptor.json`).
 *
 * Returns the descriptor's capability flags, or `null` when the plugin ships
 * no readable descriptor (unreachable, non-OK response, invalid JSON,
 * non-object payload — including arrays — or an unresolvable plugin URL).
 * Absence is an expected, non-error state for many registries — callers fall
 * back to other signals (e.g. manifest `category`). A descriptor that
 * declares no boolean flags resolves to `{}`, distinct from `null`: the
 * descriptor exists but defers entirely to the SDK's runtime defaults.
 * Authoritative validation still happens at load time in `createWamInstance`.
 *
 * A descriptor whose fetch receives no data for `stallTimeout` (30 seconds
 * by default) gives `null` too. An abort of `signal` rejects with its reason,
 * also when it lands while the response's `json()` reads the body.
 */
export async function fetchWamDescriptor(
  pluginUrl: string,
  options: FetchWamDescriptorOptions = {}
): Promise<WamDescriptorInfo | null> {
  refuseSignalAsOptions(options, 'fetchWamDescriptor', 'fetchWamDescriptor(pluginUrl, { signal })');
  // `null` from plain JavaScript is options not given, as `undefined` is.
  const given = options ?? {};
  const { signal } = given;
  assertStallTimeout(given.stallTimeout);
  signal?.throwIfAborted();
  const fetchFn = given.fetchFn ?? defaultFetch(given.stallTimeout);

  // Resolve descriptor URL; unresolvable pluginUrl returns null without calling fetchFn
  let descriptorUrl: string;
  try {
    descriptorUrl = new URL('descriptor.json', pluginUrl).href;
  } catch {
    return null;
  }

  // Fetch the descriptor; network error or non-OK response returns null
  let response: Awaited<ReturnType<WamManifestFetch>>;
  try {
    response = await callFetch(fetchFn, descriptorUrl, signal);
  } catch {
    signal?.throwIfAborted();
    return null;
  }
  signal?.throwIfAborted();

  if (!response.ok) {
    return null;
  }

  // Parse JSON; invalid JSON returns null
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    // An abort while the app's fetch reads the body is the abort, not bad JSON.
    signal?.throwIfAborted();
    return null;
  }

  // Payload must be a non-null object (not an array or primitive); otherwise return null
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return null;
  }

  // Extract boolean flags from the payload; only include fields whose value is strictly boolean
  const record = payload as Record<string, unknown>;

  return {
    ...(typeof record.apiVersion === 'string' &&
      record.apiVersion.length > 0 && { apiVersion: record.apiVersion }),
    ...(typeof record.hasAudioInput === 'boolean' && { hasAudioInput: record.hasAudioInput }),
    ...(typeof record.hasAudioOutput === 'boolean' && { hasAudioOutput: record.hasAudioOutput }),
    ...(typeof record.hasMidiInput === 'boolean' && { hasMidiInput: record.hasMidiInput }),
    ...(typeof record.hasMidiOutput === 'boolean' && { hasMidiOutput: record.hasMidiOutput }),
    ...(typeof record.isInstrument === 'boolean' && { isInstrument: record.isInstrument }),
  };
}
