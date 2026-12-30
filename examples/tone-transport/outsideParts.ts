/**
 * What the "Tone Transport" demo plays outside the editor: only Tone's public
 * API, on Tone's own Transport, with the times in Tone's notation.
 */
import type * as ToneNs from 'tone';

export type ToneModule = typeof ToneNs;
export type PartId = 'loop' | 'sequence' | 'bell' | 'ticks' | 'delay';
export type PartSwitches = Readonly<Record<PartId, boolean>>;

/** The beat of the part in ticks, from 0: in bar 2, also in 3/4 and 6/8. */
export const TICKS_BEAT = 5;

/** `ppqn` is the adapter's, and so the `PPQ` of Tone's Transport: the ticks of a beat in `"…i"`. */
export const partList = (
  ppqn: number
): ReadonlyArray<{ readonly id: PartId; readonly label: string }> => [
  { id: 'loop', label: 'Hi-hat: Tone.Loop "4n"' },
  { id: 'sequence', label: 'Melody: Tone.Sequence "8n"' },
  { id: 'bell', label: 'Bell: Transport.schedule "2:0:0"' },
  { id: 'ticks', label: `Block: Transport.schedule "${TICKS_BEAT * ppqn}i"` },
  { id: 'delay', label: 'Echo on the melody: delay "8n"' },
];
export const ALL_ON: PartSwitches = {
  loop: true,
  sequence: true,
  bell: true,
  ticks: true,
  delay: true,
};

const MELODY = ['A4', 'C5', 'E5', 'C5', 'D5', 'E5', 'G5', 'E5'];
const ECHO_LEVEL = 0.4;

/** Called for each event, with the context time Tone gave the callback. */
export type OutsideEventListener = (part: PartId, time: number) => void;

export interface OutsideParts {
  setSwitches(switches: PartSwitches): void;
  /** Seconds between a note and its echo, now. */
  delaySeconds(): number;
  dispose(): void;
}

/** On the Transport of Tone's current context: the page's, or the one of a `Tone.Offline()`. */
export function createOutsideParts(
  Tone: ToneModule,
  initial: PartSwitches,
  ppqn: number,
  onEvent?: OutsideEventListener
): OutsideParts {
  const transport = Tone.getTransport();
  let switches = initial;

  const output = new Tone.Volume(-12).toDestination();
  const filter = new Tone.Filter(7000, 'highpass').connect(output);
  const hat = new Tone.NoiseSynth({
    envelope: { attack: 0.001, decay: 0.04, sustain: 0, release: 0.02 },
  }).connect(filter);
  const delay = new Tone.FeedbackDelay({
    delayTime: '8n',
    feedback: 0.3,
    maxDelay: 2,
    wet: initial.delay ? ECHO_LEVEL : 0,
  }).connect(output);
  const lead = new Tone.Synth({
    oscillator: { type: 'triangle' },
    envelope: { attack: 0.003, decay: 0.08, sustain: 0.1, release: 0.08 },
    volume: -8,
  }).connect(delay);
  const bell = new Tone.Synth({
    oscillator: { type: 'sine' },
    envelope: { attack: 0.002, decay: 1.2, sustain: 0, release: 0.3 },
    volume: -2,
  }).connect(output);
  const block = new Tone.Synth({
    oscillator: { type: 'square' },
    envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 },
    volume: -6,
  }).connect(output);

  const loop = new Tone.Loop((time) => {
    if (!switches.loop) return;
    onEvent?.('loop', time);
    hat.triggerAttackRelease('32n', time);
  }, '4n').start(0);

  const sequence = new Tone.Sequence(
    (time, note) => {
      if (!switches.sequence) return;
      onEvent?.('sequence', time);
      lead.triggerAttackRelease(note, '16n', time);
    },
    MELODY,
    '8n'
  ).start(0);

  const bellId = transport.schedule((time) => {
    if (!switches.bell) return;
    onEvent?.('bell', time);
    bell.triggerAttackRelease('A5', 1, time);
  }, '2:0:0');

  const ticksId = transport.schedule(
    (time) => {
      if (!switches.ticks) return;
      onEvent?.('ticks', time);
      block.triggerAttackRelease('E6', '32n', time);
    },
    `${TICKS_BEAT * ppqn}i`
  );

  return {
    setSwitches(next) {
      switches = next;
      delay.wet.value = next.delay ? ECHO_LEVEL : 0;
    },
    delaySeconds: () => Number(delay.delayTime.value),
    dispose() {
      transport.clear(bellId);
      transport.clear(ticksId);
      loop.dispose();
      sequence.dispose();
      [hat, filter, lead, bell, block, delay, output].forEach((node) => node.dispose());
    },
  };
}
