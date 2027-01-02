/**
 * What a player with an AudioContext is heard at: 0 while its element is muted,
 * its volume otherwise. WebKit goes on sending a muted element's sound to the
 * context for seconds, so the gain has to follow the element.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaElementPlayout } from '../src/MediaElementPlayout';
import type { MediaElementTrackOptions } from '../src/MediaElementTrack';
import { FakeAudio } from '../../../scripts/testing/fake-audio.mjs';

function setup({
  state = 'running',
  element: given = undefined as FakeAudio | undefined,
  ...options
}: { state?: string; element?: FakeAudio } & Partial<MediaElementTrackOptions> = {}) {
  const node = () => ({
    connect() {},
    disconnect() {},
    gain: {
      value: 1,
      cancelScheduledValues() {},
      setValueAtTime() {},
      linearRampToValueAtTime() {},
    },
  });
  const context = {
    state,
    currentTime: 0,
    destination: {},
    createMediaElementSource: node,
    createGain: node,
    resume: async () => void (context.state = 'running'),
  };
  const playout = new MediaElementPlayout();
  const track = playout.addTrack({
    source: given ? (given as unknown as HTMLAudioElement) : 'a.mp3',
    audioContext: context as unknown as AudioContext,
    ...options,
  });
  const element = given ?? FakeAudio.last;
  const level = () => playout.outputNode!.gain.value;
  return { playout, track, element, level };
}

const settle = () => vi.advanceTimersByTimeAsync(20);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Audio', FakeAudio);
  // The page, asked whether the context of a muted element may start.
  vi.stubGlobal('document', new FakeAudio().ownerDocument);
});
afterEach(() => {
  FakeAudio.isRefusing = false;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a muted player with an AudioContext', () => {
  it.each([
    ['before the first play', () => {}],
    ['during a play', (o: ReturnType<typeof setup>) => o.playout.play()],
  ])('muted %s: is silent at once, and heard at its volume after', (_name, before) => {
    const o = setup({ volume: 0.7 });
    before(o);
    o.playout.setMute(o.track.id, true);
    expect([o.level(), o.element.muted, o.track.muted]).toEqual([0, true, true]);
    expect([o.track.volume, o.playout.isPlaying]).toEqual([0.7, _name === 'during a play']);
    o.playout.setMute(o.track.id, false);
    expect([o.level(), o.element.muted, o.track.muted]).toEqual([0.7, false, false]);
  });

  it('keeps silent through a volume change, which is heard after it', () => {
    const { playout, track, level } = setup();
    track.setMuted(true);
    playout.setMasterVolume(0.3);
    expect([level(), track.volume]).toEqual([0, 0.3]);
    track.setMuted(false);
    expect(level()).toBe(0.3);
  });

  it('has its volume at the gain alone, at once: the element stays at full volume', () => {
    const { playout, element, level } = setup();
    playout.setMasterVolume(0.3);
    expect([level(), element.volume]).toEqual([0.3, 1]);
  });

  it('is silent from the start with an element that is muted already', () => {
    const element = new FakeAudio('a.mp3');
    element.muted = true;
    const { track, level } = setup({ element, volume: 0.6 });
    expect([level(), track.muted]).toEqual([0, true]);
    track.setMuted(false);
    expect(level()).toBe(0.6);
  });

  it('stays muted through a fade and the end of a range', async () => {
    FakeAudio.isRunning = true;
    const { playout, track, element, level } = setup({ fadeIn: { duration: 2, type: 'linear' } });
    playout.play(0, 0, 1);
    await settle();
    track.setMuted(true);
    playout.seekTo(0.5);
    expect(level()).toBe(0);
    await vi.advanceTimersByTimeAsync(1500);
    expect([playout.isPlaying, element.paused, level()]).toEqual([false, true, 0]);
    playout.play(0, 0, 1);
    await settle();
    expect(level()).toBe(0);
    track.setMuted(false);
    expect(level()).toBe(1);
    playout.dispose();
    FakeAudio.isRunning = false;
  });

  it('stays muted through a new source', async () => {
    const { playout, track, level } = setup();
    track.setMuted(true);
    playout.setSource({ source: 'b.mp3' });
    await settle();
    expect([level(), track.muted]).toEqual([0, true]);
  });

  it.each([
    ['is allowed', false],
    ['is refused', true],
  ])('stays muted when the start that asks the browser %s', async (_name, isRefusing) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { playout, track, element, level } = setup({ state: 'suspended' });
    track.setMuted(true);
    await settle();
    const levels: number[] = [];
    element.addEventListener('volumechange', () => levels.push(level()));
    // No click: only an element that one has played before may play (WebKit).
    FakeAudio.isRefusing = true;
    element.isUnlocked = !isRefusing;
    playout.play();
    expect(level()).toBe(0);
    await settle();
    // The question turned the sound of the element on and off again.
    expect(levels).toEqual([0, 0]);
    expect([level(), element.muted, playout.isPlaying]).toEqual([0, true, !isRefusing]);
  });
});

describe('an element that the page mutes itself', () => {
  it('is followed both ways', async () => {
    const element = new FakeAudio('a.mp3');
    const { level } = setup({ element, volume: 0.4 });
    element.muted = true;
    await settle();
    expect(level()).toBe(0);
    element.muted = false;
    await settle();
    expect(level()).toBe(0.4);
  });

  it('is followed when a load removes its volumechange', async () => {
    const element = new FakeAudio('a.mp3');
    const { level } = setup({ element });
    element.muted = true;
    element.src = 'b.mp3';
    await settle();
    expect(level()).toBe(0);
  });

  it('is followed when the first source of an empty element does', async () => {
    const element = FakeAudio.withoutSource();
    const { level } = setup({ element });
    element.muted = true;
    element.src = 'b.mp3';
    await settle();
    expect(level()).toBe(0);
  });

  it('is not followed by a disposed player', async () => {
    const element = new FakeAudio('a.mp3');
    const { track, playout } = setup({ element });
    const output = track.outputNode!;
    playout.dispose();
    element.muted = true;
    await settle();
    expect(output.gain.value).toBe(1);
  });
});

it('without an AudioContext the element alone is muted, and keeps a volume the page sets', async () => {
  const playout = new MediaElementPlayout();
  const track = playout.addTrack({ source: 'a.mp3', volume: 0.5 });
  const element = FakeAudio.last;
  track.setMuted(true);
  await settle();
  expect([element.muted, element.volume]).toEqual([true, 0.5]);
  element.volume = 0.2;
  element.muted = false;
  await settle();
  expect(element.volume).toBe(0.2);
});
