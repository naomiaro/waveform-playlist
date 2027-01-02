/** The chain of a track, connected again as `<daw-editor>` does after each edit: on the real Tone.js. */
import type { FakeAudioNode } from './helpers/realTone';
import './helpers/realTone';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createToneAdapter, type ToneAdapter } from '../TonePlayoutAdapter';
import { newPage, type Page } from './helpers/song';

const track = {
  id: 't',
  name: 't',
  kind: 'audio' as const,
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
  clips: [
    {
      id: 'c',
      start: 0,
      duration: 6,
      offset: 0,
      sourceDuration: 60,
      gain: 1,
      audioBuffer: { duration: 60, numberOfChannels: 1, sampleRate: 48000 } as AudioBuffer,
    },
  ],
};

describe('connectTrackEffects of a chain', () => {
  let page: Page;
  let adapter: ToneAdapter;
  /** What the clips of the track go through first. */
  let input: FakeAudioNode;
  let fader: FakeAudioNode;
  const node = () => page.raw.createGain() as FakeAudioNode;
  const connect = (first: FakeAudioNode, last: FakeAudioNode) =>
    adapter.transport.connectTrackEffects('t', first as never, last as never);
  const inputNow = () => {
    const { gain } = page.raw.sources[page.raw.sources.length - 1];
    return [...gain.outputs][0] as FakeAudioNode;
  };

  beforeEach(async () => {
    page = await newPage();
    adapter = createToneAdapter();
    await adapter.init();
    adapter.setTracks([track]);
    adapter.play(0);
    page.advance(0.2);
    input = inputNow();
    [fader] = [...input.outputs] as FakeAudioNode[];
  });

  it.each(['two nodes', 'one node'])('of %s, as it is: no edge is taken away', (kind) => {
    const first = node();
    const last = kind === 'one node' ? first : node();
    connect(first, last);
    const spies = [input, first, last].map((of) => vi.spyOn(of, 'disconnect'));
    connect(first, last);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect([...input.outputs]).toEqual([first]);
    expect([...last.outputs]).toEqual([fader]);
  });

  it('an edge the caller took away comes back, either one', () => {
    const [first, last] = [node(), node()];
    connect(first, last);
    for (const of of [input, last]) {
      of.outputs.clear();
      connect(first, last);
      expect([...input.outputs]).toEqual([first]);
      expect([...last.outputs]).toEqual([fader]);
    }
  });

  it('with another node at one end it is another chain: no old edge stays', () => {
    const [first, last, otherLast, otherFirst] = [node(), node(), node(), node()];
    connect(first, last);
    connect(first, otherLast);
    expect([...input.outputs]).toEqual([first]);
    expect([...last.outputs]).toEqual([]);
    expect([...otherLast.outputs]).toEqual([fader]);
    connect(otherFirst, otherLast);
    expect([...input.outputs]).toEqual([otherFirst]);
    expect([...otherLast.outputs]).toEqual([fader]);
  });

  it('taken off and connected again, it is connected once and the direct way is gone', () => {
    const [first, last] = [node(), node()];
    connect(first, last);
    adapter.transport.disconnectTrackEffects('t');
    expect([...input.outputs]).toEqual([fader]);
    connect(first, last);
    expect([...input.outputs]).toEqual([first]);
    expect([...last.outputs]).toEqual([fader]);
  });

  it('a track that was built again is connected, with the same chain', () => {
    const [first, last] = [node(), node()];
    connect(first, last);
    adapter.setTracks([track]);
    connect(first, last);
    const now = inputNow();
    expect(now).not.toBe(input);
    expect([...now.outputs]).toEqual([first]);
    expect(last.outputs.size).toBe(1);
    expect(last.outputs.has(fader)).toBe(false);
  });
});
