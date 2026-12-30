/**
 * The ids the library generates, and the types that tell a track's id from a
 * clip's (#1313). One generator for every package.
 */

/**
 * The id of a track. Any string can be one: an app's own ids need no cast.
 * The optional tag exists in the types only; it makes a `ClipId` where a
 * `TrackId` belongs a compile error. An id held in a plain `string` has no
 * tag and is not checked.
 */
export type TrackId = string & { readonly __idOf?: 'track' };

/** The id of a clip. Any string can be one, but not a `TrackId` (see there). */
export type ClipId = string & { readonly __idOf?: 'clip' };

const RANDOM_BYTES = 10;

const hex = (value: number, digits: number): string => value.toString(16).padStart(digits, '0');

/**
 * A UUIDv7 (RFC 9562, section 5.7): the time in milliseconds, then 74 random
 * bits. From `getRandomValues()`, which every page has; `randomUUID()` exists
 * only in secure contexts (HTTPS or localhost).
 */
function uuidV7(): string {
  const random = crypto.getRandomValues(new Uint8Array(RANDOM_BYTES));
  const time = hex(Date.now(), 12);
  const versioned = hex(0x70 | (random[0] & 0x0f), 2) + hex(random[1], 2);
  const variant = hex(0x80 | (random[2] & 0x3f), 2) + hex(random[3], 2);
  const node = Array.from(random.subarray(4), (byte) => hex(byte, 2)).join('');
  return `${time.slice(0, 8)}-${time.slice(8)}-${versioned}-${variant}-${node}`;
}

/** A new track id: `track_` and a UUIDv7. */
export function createTrackId(): TrackId {
  return `track_${uuidV7()}`;
}

/** A new clip id: `clip_` and a UUIDv7. */
export function createClipId(): ClipId {
  return `clip_${uuidV7()}`;
}

/** A new annotation id: `annotation_` and a UUIDv7. */
export function createAnnotationId(): string {
  return `annotation_${uuidV7()}`;
}
