import { Gain, getContext, setContext } from 'tone';
import type { PlayoutTrack, SongTempo, TrackId } from '@waveform-playlist/core';
import type { MidiRender, MidiRenderWindow } from '@waveform-playlist/engine';
import {
  createExportOfflineContext,
  EARLY_SAMPLES,
  TICK_FRAMES,
  type ExportOfflineContext,
} from './exportOfflineContext';
import { MidiToneTrack, synthVoices } from './MidiToneTrack';
import { SoundFontToneTrack } from './SoundFontToneTrack';
import type { SoundFontCache } from './SoundFontCache';
import { songTempo } from './songTempo';
import {
  midiRingEnd,
  midiTrackParts,
  soundingNotes,
  type MidiTrackParts,
  type SoundingNote,
} from './midiTrackParts';

/**
 * Builds the voices that play the track on `context` and schedules its notes;
 * the context starts at `seconds` on the timeline.
 * Nothing is awaited while `context` is Tone's global one, so neither playback
 * nor another export being built can land on it.
 */
function buildVoices(
  context: ExportOfflineContext,
  id: TrackId,
  { clips, startTime, endTime, soundFont }: MidiTrackParts,
  seconds: number
): { dispose(): void } {
  const live = getContext();
  setContext(context);
  try {
    const voices = {
      clips,
      // The mix is the export's: the voices are at unity.
      track: {
        id,
        name: id,
        gain: 1,
        muted: false,
        soloed: false,
        stereoPan: 0,
        startTime,
        endTime,
      },
      destination: new Gain(1).connect(context.destination),
      preFaderDestination: true,
    };
    const track = soundFont
      ? new SoundFontToneTrack({ ...voices, ...soundFont })
      : new MidiToneTrack(voices);
    startTransport(context, seconds);
    return track;
  } finally {
    setContext(live);
  }
}

/**
 * How long before the first note a render starts, in seconds: room for a whole
 * tick of the Transport between the two.
 */
const LEAD_SECONDS = 0.01;

/** How much longer than its note a synth voice may be taken, in seconds. */
const VOICE_FREED_SECONDS = 0.1;

/** Whether more notes sound at once than one of the synths has voices for. */
function runsOutOfVoices(notes: readonly SoundingNote[]): boolean {
  const starts = notes.map(({ start }) => start).sort((a, b) => a - b);
  const ends = notes.map(({ end }) => end + VOICE_FREED_SECONDS).sort((a, b) => a - b);
  const voices = synthVoices();
  // The note that starts `voices` notes later finds the first of them still there.
  return starts.some((start, i) => i >= voices && start < ends[i - voices]);
}

/**
 * The frame of the timeline a render of `inWindow` starts at, at the earliest a
 * block before it, where nothing sounds. It skips what cannot be heard in
 * the window, and what is heard sounds as in a render from 0: it starts with a
 * block of the clock (in which the audio nodes compute too), and
 * `startTransport` puts the notes on the same ticks.
 */
function firstFrame(
  inWindow: readonly SoundingNote[],
  all: readonly SoundingNote[],
  { soundFont }: MidiTrackParts,
  sampleRate: number
): number {
  // Which notes get no voice depends on every note before them.
  if (!soundFont && runsOutOfVoices(all)) return -TICK_FRAMES;
  const start = inWindow.reduce((first, note) => Math.min(first, note.start), Infinity);
  const blocks = Math.floor(((start - LEAD_SECONDS) * sampleRate) / TICK_FRAMES);
  return Math.max(-1, blocks) * TICK_FRAMES;
}

/**
 * Starts the Transport on its first whole tick after `seconds`, the context's 0,
 * and early: at 48 kHz every tick is a whole sample. Earlier than the clock,
 * which schedules what lies before its time: a note on the edge of a block
 * would tie with the tick there, and a rounding error would decide between that
 * edge and the next. The difference between the two, a thousandth of a sample,
 * is far more than such an error, also hours into a session.
 */
function startTransport({ transport, sampleRate }: ExportOfflineContext, seconds: number): void {
  const early = (2 * EARLY_SAMPLES) / sampleRate;
  const ticksPerSecond = transport.toTicks(1);
  const position = Math.max(0, Math.ceil((seconds + early) * ticksPerSecond) / ticksPerSecond);
  songTempo().follow(-early, seconds);
  transport.start(position - seconds - early, position);
}

/** `rendered` from its frame `skipped` on, `frames` long; a negative one leaves silence before it. */
function placed(rendered: AudioBuffer, skipped: number, frames: number): AudioBuffer {
  const { numberOfChannels, sampleRate } = rendered;
  const window = new AudioBuffer({ numberOfChannels, length: frames, sampleRate });
  for (let channel = 0; channel < numberOfChannels; channel++) {
    const samples = rendered.getChannelData(channel).subarray(Math.max(0, skipped));
    window.copyToChannel(samples, channel, Math.max(0, -skipped));
  }
  return window;
}

async function renderVoices(
  id: TrackId,
  parts: MidiTrackParts,
  notes: readonly SoundingNote[],
  { startTime, duration, sampleRate }: MidiRenderWindow
): Promise<AudioBuffer> {
  const before = Math.round(startTime * sampleRate);
  const frames = Math.max(1, Math.round(duration * sampleRate));
  const end = before + frames;
  const inWindow = notes.filter(
    (note) => note.start * sampleRate < end && note.end * sampleRate > before
  );
  if (inWindow.length === 0) {
    return new AudioBuffer({ numberOfChannels: 1, length: frames, sampleRate });
  }

  const first = firstFrame(inWindow, notes, parts, sampleRate);
  // Mono unless a voice is stereo: playback gives the effects a mono signal too.
  const channels = inWindow.reduce((most, note) => Math.max(most, note.channels), 1);
  const context = createExportOfflineContext(channels, end - first, sampleRate);
  const voices = buildVoices(context, id, parts, first / sampleRate);
  try {
    const rendered = await context.renderAudio((end - first) / sampleRate);
    return placed(rendered, before - first, frames);
  } finally {
    voices.dispose();
  }
}

/** `PlayoutAdapter.prepareMidiRender` of the Tone adapter. */
export function prepareMidiRender(
  track: PlayoutTrack,
  tempo: SongTempo,
  soundFontCache: SoundFontCache | undefined
): MidiRender | null {
  const parts = midiTrackParts(track, tempo, soundFontCache);
  if (!parts) return null;
  const notes = soundingNotes(track, tempo, soundFontCache);
  return {
    endTime: midiRingEnd(notes),
    render: (window) => renderVoices(track.id, parts, notes, window),
  };
}
