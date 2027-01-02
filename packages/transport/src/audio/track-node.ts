import type { TrackId } from '@waveform-playlist/core';
import { createPanStage, type DecidedPanLaw, type PanStage } from '@waveform-playlist/core';

const PREFIX = '[waveform-playlist] ';

/**
 * One track's signal path:
 *
 *   clip sources → input → [effects insert] → volume → pan → mute → output
 *
 * Effects are PRE-FADER inserts (#660), the usual DAW convention: the
 * chain sees the clips' own level and channel layout, so the volume fader
 * and pan only place the processed track in the mix — they never change
 * how hard a compressor or distortion works. Mute sits last, so a muted
 * (or un-soloed) track is silent including its effect tails.
 *
 * Pan is core's gain-matrix stage, not a `StereoPannerNode` (#669): a
 * panner picks its law from the layout it RECEIVES, which pre-fader is the
 * effects chain's output — a stereo reverb on a mono track would sit ~3 dB
 * louder at centre. The stage takes its law from `panLaw` (the track's own,
 * core's `trackPanLaw`), whatever the chain outputs.
 */
export class TrackNode {
  readonly id: TrackId;
  private _inputNode: GainNode;
  private _volumeNode: GainNode;
  private _panStage: PanStage;
  private _muteNode: GainNode;
  private _effects: { input: AudioNode; output: AudioNode } | null = null;
  private _hadEffects = false;

  constructor(id: TrackId, audioContext: AudioContext, panLaw: DecidedPanLaw = 'mono') {
    this.id = id;
    // First: a law that is not 'mono' or 'stereo' throws here, before a node
    // exists that nothing would disconnect. `null` is a law that was not
    // given (the default parameter covers only `undefined`).
    this._panStage = createPanStage(audioContext, 0, panLaw ?? 'mono');
    // Unity-gain summing point for the track's clip sources — the stable
    // node an effects chain is inserted after.
    this._inputNode = audioContext.createGain();
    this._volumeNode = audioContext.createGain();
    this._muteNode = audioContext.createGain();

    // Wire: input → volume → pan → mute (caller connects output via connectOutput)
    this._inputNode.connect(this._volumeNode);
    this._volumeNode.connect(this._panStage.input);
    this._panStage.output.connect(this._muteNode);
  }

  /** Where clip sources connect (pre-fader, pre-effects). */
  get input(): GainNode {
    return this._inputNode;
  }

  /** Connect this track's output to a destination (master node) */
  connectOutput(destination: AudioNode): void {
    this._muteNode.connect(destination);
  }

  setVolume(value: number): void {
    this._volumeNode.gain.value = value;
  }

  setPan(value: number): void {
    this._panStage.setPan(value);
  }

  /** Switch the pan law: 'mono' (−3 dB per side at centre) or 'stereo'
   *  (unity at centre). The gains ramp; the law it already has does nothing. */
  setPanLaw(panLaw: DecidedPanLaw): void {
    this._panStage.setPanLaw(panLaw);
  }

  setMute(muted: boolean): void {
    this._muteNode.gain.value = muted ? 0 : 1;
  }

  /**
   * Insert an effects chain between the track input and the fader:
   * `input → effectsInput … effectsOutput → volume`. The transport owns
   * BOTH edges — the caller only builds what lies between the two nodes
   * (pass the same node twice for a single-node effect). Replaces any
   * chain connected earlier. The chain that is connected already is never let
   * go: a block rendered in between would be missing from what sounds.
   */
  connectEffects(effectsInput: AudioNode, effectsOutput: AudioNode): void {
    if (this._effects?.input === effectsInput && this._effects.output === effectsOutput) {
      // Connecting twice adds nothing; an edge the caller took away comes back.
      this._inputNode.connect(effectsInput);
      effectsOutput.connect(this._volumeNode);
      return;
    }
    this.disconnectEffects();
    this._inputNode.disconnect();
    this._inputNode.connect(effectsInput);
    effectsOutput.connect(this._volumeNode);
    this._effects = { input: effectsInput, output: effectsOutput };
    this._hadEffects = true;
  }

  /** Remove the effects chain and restore `input → volume`. No-op without one. */
  disconnectEffects(): void {
    if (!this._effects) {
      return;
    }
    this._releaseEffectsReturn();
    this._inputNode.disconnect();
    this._inputNode.connect(this._volumeNode);
    this._effects = null;
  }

  /**
   * Whether the track has an effects chain or had one.
   * @internal
   */
  get hadEffects(): boolean {
    return this._hadEffects;
  }

  dispose(): void {
    // The chain's return edge would otherwise keep feeding (and retaining)
    // this dead track's volume node.
    this._releaseEffectsReturn();
    this._effects = null;
    for (const node of [this._inputNode, this._volumeNode, this._muteNode]) {
      try {
        node.disconnect();
      } catch (err) {
        console.warn(PREFIX + 'TrackNode.dispose: error disconnecting node:', String(err));
      }
    }
    this._panStage.dispose();
  }

  /** Targeted disconnect of `effectsOutput → volume` — other consumers of
   *  the chain's output (analyser taps) keep their edges. */
  private _releaseEffectsReturn(): void {
    if (!this._effects) {
      return;
    }
    try {
      this._effects.output.disconnect(this._volumeNode);
    } catch (err) {
      // The consumer may have torn its chain down first; the track must
      // still be able to restore its own routing.
      console.warn(
        PREFIX + 'TrackNode: effects chain was already disconnected from track "' + this.id + '": ',
        String(err)
      );
    }
  }
}
