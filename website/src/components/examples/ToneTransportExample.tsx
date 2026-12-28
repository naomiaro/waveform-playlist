/**
 * Tone Transport Example
 *
 * Clips in the editor, and parts of the page's own on Tone.js's Transport, in
 * Tone's notation ("4n", "8n", "2:0:0"), with a readout of how far apart they
 * are. The song, the parts and the measuring are in examples/tone-transport,
 * which the web component page (examples/dawcore-tone/tone-transport.html)
 * shares.
 */
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import styled from 'styled-components';
import {
  KeyboardShortcuts,
  PlayPauseButton,
  StopButton,
  WaveformPlayhead,
  WaveformSelection,
  WaveformTimescale,
  WaveformTracks,
  WaveformClipHeaders,
  WaveformViewOptions,
  useIsPlaying,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
  useArrangement,
  useCreateArrangement,
  useEditorControls,
  useEngineRefs,
  useMixer,
  useTimeline,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { useExportWav } from '@waveform-playlist/browser/tone';
import {
  BaseButton,
  BaseCheckbox,
  BaseInputSmall,
  BaseSelectSmall,
  InlineLabel,
} from '@waveform-playlist/ui-components';
import { useDocusaurusTheme } from '../../hooks/useDocusaurusTheme';
import {
  AT_REST_HINT,
  PPQNS,
  ToneTransportDemo,
  loadWithPpqn,
  ppqnOfPage,
  readoutText,
  verdictText,
} from '../../../../examples/tone-transport/demo';
import { ALL_ON, partList, type PartId } from '../../../../examples/tone-transport/outsideParts';
import { downloadFile, mixToWav } from '../../../../examples/tone-transport/exportWav';
import {
  BPM_LIMITS,
  METERS,
  PRESETS,
  buildTracks,
  createSong,
  presetBpm,
  type MeterId,
  type PresetId,
  type SongChoice,
} from '../../../../examples/tone-transport/song';
import type { SyncReadout } from '../../../../examples/tone-transport/syncMeter';

/** The page is client-only: its address is there when this module loads. */
const PPQN = ppqnOfPage();
const FIRST_CHOICE: SongChoice = { preset: 'one', meter: '4/4', bpm: presetBpm('one') };

const Controls = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  margin-bottom: 14px;
`;

const Parts = styled.fieldset`
  display: flex;
  flex-wrap: wrap;
  gap: 4px 18px;
  margin: 0 0 10px;
  padding: 8px 12px;
  border: 1px solid var(--ifm-color-emphasis-500);

  legend {
    padding: 0 6px;
  }

  label {
    min-height: 24px;
  }
`;

const ToggleButton = styled(BaseButton)`
  &[aria-pressed='true'] {
    background: var(--ifm-color-primary);
    color: var(--wfpl-on-primary);
  }
`;

// Keeps its place: the editor below must not move
const AtRestHint = styled.span<{ $isShown: boolean }>`
  font-size: 14px;
  visibility: ${({ $isShown }) => ($isShown ? 'visible' : 'hidden')};
`;

const BpmInput = styled(BaseInputSmall)`
  width: 70px;

  &[aria-disabled='true'] {
    opacity: 0.6;
    cursor: not-allowed;
  }
`;

// Always there and one line high: the editor below must not move
const Message = styled.div`
  height: 1.5em;
  line-height: 1.5;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--wfpl-warning-text);
`;

const Readout = styled.section`
  margin-top: 16px;
  max-width: 640px;
  font-family: 'Courier New', monospace;

  dl {
    display: grid;
    grid-template-columns: auto auto;
    gap: 4px 20px;
    margin: 8px 0;
  }
  dt {
    font-weight: normal;
  }
  dd {
    margin: 0;
    text-align: right;
  }
`;

const Verdict = styled.div`
  font-size: 1.15rem;
  font-weight: bold;

  &[data-in-time='false'] {
    color: var(--wfpl-danger-text);
  }
  &[data-in-time='true'] {
    text-decoration: underline;
    text-underline-offset: 4px;
  }
`;

function SyncReadoutView({ demo }: { demo: ToneTransportDemo | null }) {
  const [readout, setReadout] = useState<SyncReadout | null>(null);

  useEffect(() => {
    if (!demo) return;
    setReadout(demo.read());
    // At rest the last numbers of the play stay.
    const timer = setInterval(() => {
      const next = demo.read();
      if (next.isPlaying) setReadout(next);
    }, 100);
    return () => clearInterval(timer);
  }, [demo]);

  return (
    <Readout aria-labelledby="tone-transport-readout">
      <h2 id="tone-transport-readout" className="heading-as-h3">
        Is it in time?
      </h2>
      <Verdict data-in-time={String(readout?.isInTime ?? '')}>
        {readout ? verdictText(readout) : 'Press Play'}
      </Verdict>
      <dl>
        {readout &&
          readoutText(readout).map(([term, value]) => (
            <React.Fragment key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </React.Fragment>
          ))}
      </dl>
    </Readout>
  );
}

function DemoControls({ children }: { children: React.ReactNode }) {
  const arrangement = useArrangement();
  const { canPlay, isPlaying, isStarting } = useIsPlaying();
  // The arrangement refuses another tempo while it plays
  const isLocked = isPlaying || isStarting;
  const hintId = useId();
  const { setLoopEnabled, setLoopRegion } = useEditorControls();
  const { playoutRef } = useEngineRefs();
  const { tracks } = useTimeline();
  const { trackStates } = useMixer();
  const { exportWav } = useExportWav();

  const [demo, setDemo] = useState<ToneTransportDemo | null>(null);
  const [choice, setChoice] = useState(FIRST_CHOICE);
  const [bpmText, setBpmText] = useState(String(FIRST_CHOICE.bpm));
  const [switches, setSwitches] = useState(ALL_ON);
  const [isLooping, setIsLooping] = useState(false);
  const [message, setMessage] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const isLoopingRef = useRef(false);

  // The outside parts, once the adapter has given Tone its audio context
  useEffect(() => {
    if (!canPlay) return;
    let isGone = false;
    let made: ToneTransportDemo | null = null;
    void import('tone')
      .then((tone) => {
        if (isGone) return;
        made = new ToneTransportDemo({
          tone,
          arrangement,
          ppqn: PPQN,
          choice: FIRST_CHOICE,
          switches: ALL_ON,
          player: {
            position: () => {
              const engine = playoutRef.current;
              return engine?.getState().isPlaying ? engine.getCurrentTime() : null;
            },
            loop: () => (isLoopingRef.current && made ? made.loop : null),
          },
        });
        setDemo(made);
      })
      .catch((err: unknown) => {
        console.warn('[demo] Tone.js did not load: ' + String(err));
        setMessage('Tone.js did not load: ' + String(err));
      });
    return () => {
      isGone = true;
      made?.dispose();
      setDemo(null);
    };
  }, [canPlay, arrangement, playoutRef]);

  const followLoop = (enabled: boolean) => {
    if (!demo) return;
    isLoopingRef.current = enabled;
    setIsLooping(enabled);
    setLoopRegion(demo.loop.start, demo.loop.end);
    setLoopEnabled(enabled);
  };

  const choose = (change: Partial<SongChoice>) => {
    if (!demo || isLocked) return;
    const next = { ...choice, ...change };
    demo.setChoice(next);
    setChoice(next);
    setBpmText(String(next.bpm));
    followLoop(isLooping);
    setMessage('');
  };

  const commitBpm = () => {
    const bpm = Number(bpmText);
    if (bpm === choice.bpm) return;
    if (!isLocked && bpm >= BPM_LIMITS.min && bpm <= BPM_LIMITS.max) choose({ bpm });
    else setBpmText(String(choice.bpm));
  };

  const switchPart = (id: PartId, isOn: boolean) => {
    const next = { ...switches, [id]: isOn };
    setSwitches(next);
    demo?.setSwitches(next);
  };

  const exportAll = useCallback(async () => {
    if (!demo) return;
    setIsExporting(true);
    setMessage('Rendering');
    try {
      const { audioBuffer } = await exportWav(tracks, trackStates, { autoDownload: false });
      const outside = await demo.renderOutside(audioBuffer.duration, audioBuffer.sampleRate);
      downloadFile(mixToWav(audioBuffer, outside), 'tone-transport.wav');
      setMessage('Exported tone-transport.wav');
    } catch (err) {
      console.warn('[demo] export failed: ' + String(err));
      setMessage('Export failed: ' + String(err));
    } finally {
      setIsExporting(false);
    }
  }, [demo, exportWav, tracks, trackStates]);

  return (
    <>
      <Controls>
        <PlayPauseButton />
        <StopButton />
        <ToggleButton type="button" aria-pressed={isLooping} onClick={() => followLoop(!isLooping)}>
          Loop bars 2-3
        </ToggleButton>
        <InlineLabel>
          Tempos{' '}
          <BaseSelectSmall
            value={choice.preset}
            disabled={isLocked}
            aria-describedby={hintId}
            onChange={(e) => {
              const preset = e.target.value as PresetId;
              choose({ preset, bpm: presetBpm(preset) });
            }}
          >
            {PRESETS.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </BaseSelectSmall>
        </InlineLabel>
        <InlineLabel>
          Tempo at the start{' '}
          <BpmInput
            type="number"
            readOnly={isLocked}
            aria-disabled={isLocked}
            aria-describedby={hintId}
            min={BPM_LIMITS.min}
            max={BPM_LIMITS.max}
            value={bpmText}
            onChange={(e) => setBpmText(e.target.value)}
            onBlur={commitBpm}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitBpm();
            }}
          />
        </InlineLabel>
        <InlineLabel>
          Meter{' '}
          <BaseSelectSmall
            value={choice.meter}
            disabled={isLocked}
            aria-describedby={hintId}
            onChange={(e) => choose({ meter: e.target.value as MeterId })}
          >
            {METERS.map((meter) => (
              <option key={meter} value={meter}>
                {meter}
              </option>
            ))}
          </BaseSelectSmall>
        </InlineLabel>
        <AtRestHint id={hintId} $isShown={isLocked}>
          {AT_REST_HINT}
        </AtRestHint>
        <InlineLabel>
          Ticks per quarter note (loads the page again){' '}
          <BaseSelectSmall value={PPQN} onChange={(e) => loadWithPpqn(e.target.value)}>
            {PPQNS.map((ppqn) => (
              <option key={ppqn} value={ppqn}>
                {ppqn}
              </option>
            ))}
          </BaseSelectSmall>
        </InlineLabel>
        <BaseButton
          type="button"
          aria-disabled={isExporting || undefined}
          onClick={() => {
            if (!isExporting) void exportAll();
          }}
        >
          Export WAV
        </BaseButton>
      </Controls>
      <Parts>
        <legend>Outside the editor</legend>
        {partList(PPQN).map(({ id, label }) => (
          <InlineLabel key={id}>
            <BaseCheckbox
              type="checkbox"
              checked={switches[id]}
              onChange={(e) => switchPart(id, e.target.checked)}
            />{' '}
            {label}
          </InlineLabel>
        ))}
      </Parts>
      <Message role="status" title={message}>
        {message}
      </Message>
      {children}
      <SyncReadoutView demo={demo} />
    </>
  );
}

export function ToneTransportExample() {
  const { theme } = useDocusaurusTheme();
  const [firstSong] = useState(() => createSong(FIRST_CHOICE, PPQN));
  const arrangement = useCreateArrangement(() => buildTracks(firstSong), {
    musicalTime: firstSong.musicalTime,
  });
  const createAdapter = useToneAdapter({ ppqn: PPQN });

  return (
    <WebAudioProvider
      arrangement={arrangement}
      createAdapter={createAdapter}
      samplesPerPixel={1024}
      mono
      automaticScroll
      theme={theme}
    >
      <KeyboardShortcuts playback />
      <DemoControls>
        <WaveformViewOptions waveHeight={70}>
          <WaveformRoot>
            <WaveformTimescale />
            <WaveformLoopRegion />
            <WaveformTrackControls />
            <WaveformTracks>
              <WaveformClipHeaders />
            </WaveformTracks>
            <WaveformSelection />
            <WaveformPlayhead />
          </WaveformRoot>
        </WaveformViewOptions>
      </DemoControls>
    </WebAudioProvider>
  );
}
