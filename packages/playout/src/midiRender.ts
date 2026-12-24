import { Gain, getContext, setContext } from 'tone';
import type { PlayoutTrack, TrackId } from '@waveform-playlist/core';
import type { MidiRender, MidiRenderWindow } from '@waveform-playlist/engine';
import { createExportOfflineContext, type ExportOfflineContext } from './exportOfflineContext';
import { MidiToneTrack } from './MidiToneTrack';
import { SoundFontToneTrack } from './SoundFontToneTrack';
import type { SoundFontCache } from './SoundFontCache';
import { midiRingEnd, midiTrackParts, type MidiTrackParts } from './midiTrackParts';

/** The snare's noise is stereo. */
const CHANNELS = 2;

/**
 * Builds the voices that play the track on `context` and schedules its notes.
 * Nothing is awaited while `context` is Tone's global one, so neither playback
 * nor another export being built can land on it.
 */
function buildVoices(
  context: ExportOfflineContext,
  id: TrackId,
  { clips, startTime, endTime, soundFont }: MidiTrackParts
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
    context.transport.start(0);
    return track;
  } finally {
    setContext(live);
  }
}

async function renderVoices(
  id: TrackId,
  parts: MidiTrackParts,
  { startTime, duration, sampleRate }: MidiRenderWindow
): Promise<AudioBuffer> {
  // From the timeline's start, so a note that began before the window is in it
  // as it sounds there; what lies before the window is cut off.
  const before = Math.round(startTime * sampleRate);
  const frames = Math.round(duration * sampleRate);
  const context = createExportOfflineContext(CHANNELS, before + frames, sampleRate);
  const voices = buildVoices(context, id, parts);
  try {
    const rendered = await context.renderAudio((before + frames) / sampleRate);
    if (before === 0) return rendered;
    const window = new AudioBuffer({ numberOfChannels: CHANNELS, length: frames, sampleRate });
    for (let channel = 0; channel < CHANNELS; channel++) {
      window.copyToChannel(rendered.getChannelData(channel).subarray(before), channel);
    }
    return window;
  } finally {
    voices.dispose();
  }
}

/** `PlayoutAdapter.prepareMidiRender` of the Tone adapter. */
export function prepareMidiRender(
  track: PlayoutTrack,
  soundFontCache: SoundFontCache | undefined
): MidiRender | null {
  const parts = midiTrackParts(track, soundFontCache);
  if (!parts) return null;
  return {
    endTime: midiRingEnd(track, soundFontCache),
    render: (window) => renderVoices(track.id, parts, window),
  };
}
