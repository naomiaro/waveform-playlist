import type { ClipId, TrackId } from '@waveform-playlist/core';
import type { ClipPart, ClipRegistration } from './registrations';

/** Audio the workers have, for as long as a clip uses it. */
export interface SharedAudio {
  /** The id it has in the workers. */
  readonly key: string;
  readonly sampleRate: number;
  readonly channelCount: number;
}

export interface ClipEntry extends ClipPart {
  readonly trackId: TrackId;
  readonly audio: SharedAudio;
}

/** What a registration changed. */
export interface ClipChange {
  readonly before?: ClipEntry;
  readonly now: ClipEntry;
  /** The channels of audio the workers do not have yet. */
  readonly newChannels?: readonly Float32Array[];
  /** Audio no clip uses any more. */
  readonly unused?: SharedAudio;
}

/** The registered clips, and the audio they share. */
export class ClipRegistry {
  private readonly clips = new Map<ClipId, ClipEntry>();
  /** By what the app knows the audio by. */
  private readonly byName = new Map<object, SharedAudio>();
  private readonly users = new Map<SharedAudio, { name?: object; clips: Set<ClipId> }>();
  private count = 0;

  get(clipId: ClipId): ClipEntry | undefined {
    return this.clips.get(clipId);
  }

  ids(): ClipId[] {
    return [...this.clips.keys()];
  }

  /** Null when the clip is registered like this already. */
  add(reg: ClipRegistration): ClipChange | null {
    const { clipId, trackId, offsetSamples, durationSamples } = reg;
    const before = this.clips.get(clipId);
    const known = reg.audio && this.byName.get(reg.audio);
    // Read once, and only for audio that is new: it can be a getter.
    const channels = known ? undefined : reg.channelData;
    if (
      before?.audio === known &&
      before?.trackId === trackId &&
      before.offsetSamples === offsetSamples &&
      before.durationSamples === durationSamples
    ) {
      return null;
    }
    const audio = known ?? {
      key: `audio-${++this.count}`,
      sampleRate: reg.sampleRate,
      channelCount: channels!.length,
    };
    if (!known) {
      if (reg.audio) this.byName.set(reg.audio, audio);
      this.users.set(audio, { name: reg.audio, clips: new Set() });
    }
    this.users.get(audio)!.clips.add(clipId);
    const now = { trackId, audio, offsetSamples, durationSamples };
    this.clips.set(clipId, now);
    const isSwapped = before !== undefined && before.audio !== audio;
    return {
      before,
      now,
      newChannels: channels,
      unused: isSwapped ? this.release(clipId, before.audio) : undefined,
    };
  }

  /** Returns the audio no clip uses any more, if there is any. */
  remove(clipId: ClipId): SharedAudio | undefined {
    const clip = this.clips.get(clipId);
    this.clips.delete(clipId);
    return clip && this.release(clipId, clip.audio);
  }

  private release(clipId: ClipId, audio: SharedAudio): SharedAudio | undefined {
    const { name, clips } = this.users.get(audio)!;
    clips.delete(clipId);
    if (clips.size > 0) return undefined;
    this.users.delete(audio);
    if (name) this.byName.delete(name);
    return audio;
  }

  clear(): void {
    this.clips.clear();
    this.byName.clear();
    this.users.clear();
  }
}
