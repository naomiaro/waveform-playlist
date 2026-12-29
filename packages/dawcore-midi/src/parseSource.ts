import { parseMidiFile, parseMidiUrl, type ParsedMidi } from './parseMidiFile';

/**
 * The parsed file. An abort while a Blob is being read is checked before its
 * bytes are parsed, so it rejects with the signal's reason also for bytes
 * that are not MIDI, and nothing is parsed for a load nobody waits for.
 */
export async function parseSource(
  caller: string,
  src: string | File | Blob,
  flatten: boolean | undefined,
  signal: AbortSignal | undefined,
  stallTimeout: number | undefined
): Promise<ParsedMidi> {
  if (typeof src === 'string') return parseMidiUrl(src, { flatten, signal, stallTimeout });
  let bytes: ArrayBuffer;
  try {
    bytes = await src.arrayBuffer();
  } catch (error) {
    signal?.throwIfAborted();
    const file = 'name' in src ? `the file "${src.name}"` : 'the Blob';
    throw new Error(
      `[waveform-playlist] ${caller}: ${file} (${src.size} bytes) could not be read: ${String(error)}`
    );
  }
  signal?.throwIfAborted();
  return parseMidiFile(bytes, { flatten });
}
