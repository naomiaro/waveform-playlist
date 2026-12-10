import { sitePath } from '../../utils/sitePath';
import React, { useCallback, useState } from 'react';
import { audioTrack, type AudioTrackOptions } from '@waveform-playlist/core';
import {
  configureGlobalContext,
  isNativeGlobalContext,
  supportsNativeContextMode,
} from '@waveform-playlist/playout';
import {
  PlayPauseButton,
  StopButton,
  AutomaticScrollCheckbox,
  AudioPosition,
  KeyboardShortcuts,
  WaveformTimescale,
  WaveformTracks,
  WaveformSelection,
  WaveformPlayhead,
  WaveformViewOptions,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  LoopButton,
  ZoomInButton,
  ZoomOutButton,
  MasterVolumeControl,
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
  useCreateArrangement,
  useArrangement,
  useArrangementTracks,
  useArrangementSources,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import {
  useDynamicEffects,
  useTrackDynamicEffects,
  useActiveEffects,
  WamEffectGui,
  ExportWavButton,
  type ActiveEffect,
  type TrackActiveEffect,
  type UseDynamicEffectsReturn,
  type UseTrackDynamicEffectsReturn,
} from '@waveform-playlist/browser/tone';
import { fetchWamLibrary, fetchWamDescriptor, type WamLibraryEntry } from '@dawcore/wam';
import { useDocusaurusTheme } from '../../hooks/useDocusaurusTheme';
import { registerDemoTremolo } from './demoTremoloEffect';
import { SourceLoadError } from './SourceLoadError';
import { LoadingBadge, LoadingBadgeFrame } from './LoadingBadge';
import {
  Container,
  Banner,
  StatusLine,
  Panel,
  PanelTitle,
  CountBadge,
  RacksRow,
  Row,
  Select,
  PrimaryButton,
  GhostButton,
  EmptyState,
  EntryCard,
  EntryHeader,
  EntryName,
  Badge,
  HeaderButtons,
  SmallButton,
  ParamGrid,
  ParamRow,
  ParamName,
  ParamSlider,
  ParamValue,
  GuiHost,
  CardGrid,
  PluginCard,
  CardThumb,
  CardName,
  CardMeta,
  Chips,
  Chip,
  CardButtons,
  DisabledNote,
  TransportBar,
} from './wamEffectsStyles';

// ---------------------------------------------------------------------------
// Native-context mode MUST be configured before any provider/hook creates the
// global AudioContext — WAM plugins are AudioWorklets that need a native
// context (Tone's standardized-audio-context shim can't host them). Firefox
// lacks the AudioListener position AudioParams the native path relies on, so
// we feature-detect and fall back gracefully (built-in Tone effects still run).
// ---------------------------------------------------------------------------
const wamSupported = typeof window !== 'undefined' && supportsNativeContextMode();
if (typeof window !== 'undefined' && wamSupported) {
  configureGlobalContext({ nativeAudioContext: true });
}

// A custom effect (an AudioWorkletNode) registered once for the whole app. It
// then appears in `availableEffects` and is added by id like a built-in.
if (typeof window !== 'undefined') {
  registerDemoTremolo();
}

const COMMUNITY_MANIFEST = 'https://www.webaudiomodules.com/community/plugins.json';
const COMMUNITY_BASE = 'https://www.webaudiomodules.com/community/plugins/';

// A dependable WAM 2.0 effect for one-click demoing (the community registry
// still lists WAM 1.0 plugins, which createWamInstance rejects by apiVersion).
const QUICK_ADD_URL =
  'https://www.webaudiomodules.com/community/plugins/burns-audio/delay/index.js';
const QUICK_ADD_LABEL = 'Simple Delay';

// Whiptails stems — a manageable subset so per-track racks stay readable.
const audioConfigs: AudioTrackOptions[] = [
  { src: sitePath('/media/audio/AlbertKader_Whiptails/03_Kick.opus'), name: 'Kick' },
  { src: sitePath('/media/audio/AlbertKader_Whiptails/07_Bass1.opus'), name: 'Bass' },
  { src: sitePath('/media/audio/AlbertKader_Whiptails/09_Synth1.opus'), name: 'Synth' },
  { src: sitePath('/media/audio/AlbertKader_Whiptails/11_Vox_Dry.opus'), name: 'Vox' },
];

// ---------------------------------------------------------------------------
// Community library hook
// ---------------------------------------------------------------------------

interface LibraryPlugin extends WamLibraryEntry {
  insertable: boolean;
  // Set only when NOT insertable, so the card can render a specific reason
  // instead of the generic "no audio I/O" note.
  nonInsertableReason?: 'legacy-wam1' | 'no-audio-io';
}

type LibraryStatus = 'idle' | 'loading' | 'ready' | 'error';

function useWamLibrary() {
  const [plugins, setPlugins] = useState<LibraryPlugin[]>([]);
  const [status, setStatus] = useState<LibraryStatus>('idle');

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const { entries } = await fetchWamLibrary(COMMUNITY_MANIFEST, { baseUrl: COMMUNITY_BASE });
      const withDescriptors = await Promise.all(
        entries.map(async (entry) => {
          const descriptor = await fetchWamDescriptor(entry.url);
          // A declared apiVersion starting with "1" positively identifies a
          // legacy WAM 1.0 build — reject regardless of audio-I/O flags. The
          // SDK only stamps apiVersion on the RUNTIME instance descriptor, so
          // an absent field here is NOT a signal of 1.0 — most WAM 2.0 SDK
          // builds simply omit it from the static descriptor.json.
          if (descriptor?.apiVersion?.startsWith('1')) {
            return { ...entry, insertable: false, nonInsertableReason: 'legacy-wam1' as const };
          }
          // Absent flags != false: the SDK runtime-defaults audio I/O to true.
          const audioIO =
            descriptor !== null
              ? descriptor.hasAudioInput !== false && descriptor.hasAudioOutput !== false
              : (entry.category ?? []).some((c) => c.toLowerCase() === 'effect');
          return {
            ...entry,
            insertable: audioIO,
            nonInsertableReason: audioIO ? undefined : ('no-audio-io' as const),
          };
        })
      );
      setPlugins(withDescriptors);
      setStatus('ready');
    } catch (err) {
      console.warn(
        '[wam-example] library fetch failed: ' + (err instanceof Error ? err.message : String(err))
      );
      setStatus('error');
    }
  }, []);

  return { plugins, status, load };
}

// ---------------------------------------------------------------------------
// A normalized rack-entry view — decouples the rack UI from the two different
// hook return types (ActiveEffect vs TrackActiveEffect).
// ---------------------------------------------------------------------------

interface ParamView {
  name: string;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
  value: number;
}

function toParamViews(effect: ActiveEffect | TrackActiveEffect): ParamView[] {
  return effect.definition.parameters
    .filter((p) => p.type === 'number')
    .map((p) => ({
      name: p.name,
      label: p.label,
      min: p.min ?? 0,
      max: p.max ?? 1,
      step: p.step ?? 0.01,
      unit: p.unit,
      value: effect.params[p.name] as number,
    }));
}

function formatParam(value: number, unit?: string): string {
  const formatted =
    Math.abs(value) < 10
      ? value.toFixed(2)
      : Math.abs(value) < 100
        ? value.toFixed(1)
        : Math.round(value);
  return unit ? `${formatted}${unit}` : String(formatted);
}

interface RackEntryProps {
  effect: ActiveEffect | TrackActiveEffect;
  getPlugin: () => Parameters<typeof WamEffectGui>[0]['plugin'];
  onParam: (paramName: string, value: number) => void;
  onToggleBypass: () => void;
  onRemove: () => void;
}

const RackEntry: React.FC<RackEntryProps> = ({
  effect,
  getPlugin,
  onParam,
  onToggleBypass,
  onRemove,
}) => {
  const [showGui, setShowGui] = useState(true);
  const isWam = effect.kind === 'wam';
  const params = isWam ? [] : toParamViews(effect);

  return (
    <EntryCard role="group" aria-label={effect.definition.name}>
      <EntryHeader>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <EntryName style={{ opacity: effect.bypassed ? 0.5 : 1 }}>
            {effect.definition.name}
          </EntryName>
          <Badge $kind={isWam ? 'wam' : 'native'}>
            {isWam ? 'WAM' : effect.definition.category}
          </Badge>
        </div>
        <HeaderButtons>
          {isWam && (
            <SmallButton $variant="muted" onClick={() => setShowGui((v) => !v)}>
              {showGui ? 'Hide GUI' : 'Show GUI'}
            </SmallButton>
          )}
          <SmallButton
            $variant={effect.bypassed ? 'muted' : 'active'}
            onClick={onToggleBypass}
            title={effect.bypassed ? 'Enable' : 'Bypass'}
          >
            {effect.bypassed ? 'Bypassed' : 'On'}
          </SmallButton>
          <SmallButton $variant="danger" onClick={onRemove}>
            Remove
          </SmallButton>
        </HeaderButtons>
      </EntryHeader>

      {isWam
        ? showGui && (
            <GuiHost>
              <WamEffectGui plugin={getPlugin()} />
            </GuiHost>
          )
        : params.length > 0 && (
            <ParamGrid>
              {params.map((p) => (
                <ParamRow key={p.name}>
                  <ParamName>{p.label}</ParamName>
                  <ParamSlider
                    type="range"
                    aria-label={p.label}
                    min={p.min}
                    max={p.max}
                    step={p.step}
                    value={p.value}
                    onChange={(e) => onParam(p.name, parseFloat(e.target.value))}
                  />
                  <ParamValue>{formatParam(p.value, p.unit)}</ParamValue>
                </ParamRow>
              ))}
            </ParamGrid>
          )}
    </EntryCard>
  );
};

// ---------------------------------------------------------------------------
// Rack — a titled effects chain (master or one track) with a built-in native
// effect picker. WAM inserts arrive from the library browser / quick-add bar.
// ---------------------------------------------------------------------------

interface RackProps {
  title: string;
  count: number;
  availableEffects: { id: string; name: string }[];
  onAddNative: (effectId: string) => void;
  children: React.ReactNode;
}

const Rack: React.FC<RackProps> = ({ title, count, availableEffects, onAddNative, children }) => {
  const [selected, setSelected] = useState('');

  const handleAdd = () => {
    if (selected) {
      onAddNative(selected);
      setSelected('');
    }
  };

  return (
    <Panel role="group" aria-label={title}>
      <PanelTitle>
        {title}
        {count > 0 && <CountBadge>{count}</CountBadge>}
      </PanelTitle>
      <Row style={{ marginBottom: 12 }}>
        <Select
          aria-label="Effect to add"
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
        >
          <option value="">Add effect…</option>
          {availableEffects.map((eff) => (
            <option key={eff.id} value={eff.id}>
              {eff.name}
            </option>
          ))}
        </Select>
        <PrimaryButton onClick={handleAdd} disabled={!selected}>
          Add
        </PrimaryButton>
      </Row>
      {children}
    </Panel>
  );
};

// The two racks are the only components that follow the effect lists
// (useActiveEffects). The hooks themselves do not re-render the page when a
// chain changes, so a slider step re-renders one rack.

interface MasterRackProps {
  masterFx: UseDynamicEffectsReturn;
  onError: (effectId: string, err: unknown) => void;
}

const MasterRack: React.FC<MasterRackProps> = ({ masterFx, onError }) => {
  const entries = useActiveEffects(masterFx.effects);
  return (
    <Rack
      title="Master chain"
      count={entries.length}
      availableEffects={masterFx.availableEffects}
      onAddNative={(effectId) => {
        masterFx.addEffect(effectId).catch((err) => onError(effectId, err));
      }}
    >
      {entries.length === 0 ? (
        <EmptyState>No master effects. Add an effect or a community WAM above.</EmptyState>
      ) : (
        entries.map((effect) => (
          <RackEntry
            key={effect.instanceId}
            effect={effect}
            getPlugin={() => masterFx.getWamPlugin(effect.instanceId)}
            onParam={(name, value) => masterFx.updateParameter(effect.instanceId, name, value)}
            onToggleBypass={() => masterFx.toggleBypass(effect.instanceId)}
            onRemove={() => masterFx.removeEffect(effect.instanceId)}
          />
        ))
      )}
    </Rack>
  );
};

interface TrackRackProps {
  trackFx: UseTrackDynamicEffectsReturn;
  trackId: string;
  trackName: string;
  onError: (effectId: string, err: unknown) => void;
}

const TrackRack: React.FC<TrackRackProps> = ({ trackFx, trackId, trackName, onError }) => {
  const entries = useActiveEffects(trackFx.getTrackEffects(trackId));
  return (
    <Rack
      title={trackName + ' chain'}
      count={entries.length}
      availableEffects={trackFx.availableEffects}
      onAddNative={(effectId) => {
        trackFx.addEffectToTrack(trackId, effectId).catch((err) => onError(effectId, err));
      }}
    >
      {entries.length === 0 ? (
        <EmptyState>No effects on this track yet.</EmptyState>
      ) : (
        entries.map((effect) => (
          <RackEntry
            key={effect.instanceId}
            effect={effect}
            getPlugin={() => trackFx.getTrackWamPlugin(trackId, effect.instanceId)}
            onParam={(name, value) =>
              trackFx.updateTrackEffectParameter(trackId, effect.instanceId, name, value)
            }
            onToggleBypass={() => trackFx.toggleBypass(trackId, effect.instanceId)}
            onRemove={() => trackFx.removeEffectFromTrack(trackId, effect.instanceId)}
          />
        ))
      )}
    </Rack>
  );
};

// ---------------------------------------------------------------------------
// Library browser
// ---------------------------------------------------------------------------

interface LibraryBrowserProps {
  wamEnabled: boolean;
  addingKey: string | null;
  selectedTrackName: string;
  onAddWam: (url: string, label: string, target: 'master' | 'track') => void;
}

const LibraryBrowser: React.FC<LibraryBrowserProps> = ({
  wamEnabled,
  addingKey,
  selectedTrackName,
  onAddWam,
}) => {
  const { plugins, status, load } = useWamLibrary();

  return (
    <Panel>
      <PanelTitle>
        Community plugin library
        {plugins.length > 0 && <CountBadge>{plugins.length}</CountBadge>}
      </PanelTitle>

      <Row>
        <PrimaryButton onClick={load} disabled={status === 'loading'}>
          {status === 'loading'
            ? 'Loading…'
            : status === 'ready'
              ? 'Refresh library'
              : 'Browse community plugins'}
        </PrimaryButton>
        {wamEnabled && (
          <GhostButton
            onClick={() => onAddWam(QUICK_ADD_URL, QUICK_ADD_LABEL, 'master')}
            disabled={addingKey !== null}
          >
            + {QUICK_ADD_LABEL} → Master
          </GhostButton>
        )}
        <CardMeta>
          Plugins load from webaudiomodules.com (network required). WAM 1.0 entries are rejected on
          insert.
        </CardMeta>
      </Row>

      {status === 'error' && (
        <EmptyState style={{ marginTop: 12 }}>
          Could not reach the community library. webaudiomodules.com must be reachable.
          <div style={{ marginTop: 10 }}>
            <PrimaryButton onClick={load}>Retry</PrimaryButton>
          </div>
        </EmptyState>
      )}

      {status === 'ready' && plugins.length > 0 && (
        <CardGrid>
          {plugins.map((plugin) => {
            const masterKey = 'master::' + plugin.url;
            const trackKey = 'track::' + plugin.url;
            return (
              <PluginCard key={plugin.url}>
                {plugin.thumbnail && <CardThumb src={plugin.thumbnail} alt="" loading="lazy" />}
                <CardName>{plugin.name}</CardName>
                {plugin.vendor && <CardMeta>{plugin.vendor}</CardMeta>}
                {plugin.description && <CardMeta>{plugin.description}</CardMeta>}
                {plugin.category && plugin.category.length > 0 && (
                  <Chips>
                    {plugin.category.map((c) => (
                      <Chip key={c}>{c}</Chip>
                    ))}
                  </Chips>
                )}
                <CardButtons>
                  {!plugin.insertable ? (
                    <DisabledNote>
                      {plugin.nonInsertableReason === 'legacy-wam1'
                        ? 'WAM 1.0 (legacy) — not insertable'
                        : 'Instrument / no audio I/O — not insertable'}
                    </DisabledNote>
                  ) : wamEnabled ? (
                    <>
                      <GhostButton
                        onClick={() => onAddWam(plugin.url, plugin.name, 'master')}
                        disabled={addingKey !== null}
                      >
                        {addingKey === masterKey ? 'Adding…' : '+ Master'}
                      </GhostButton>
                      <GhostButton
                        onClick={() => onAddWam(plugin.url, plugin.name, 'track')}
                        disabled={addingKey !== null}
                      >
                        {addingKey === trackKey ? 'Adding…' : `+ ${selectedTrackName}`}
                      </GhostButton>
                    </>
                  ) : (
                    <DisabledNote>WAM insert needs a native-context browser</DisabledNote>
                  )}
                </CardButtons>
              </PluginCard>
            );
          })}
        </CardGrid>
      )}
    </Panel>
  );
};

// ---------------------------------------------------------------------------
// Transport + waveform + export (inside the provider)
// ---------------------------------------------------------------------------

interface WamControlsProps {
  offlineMaster: ReturnType<ReturnType<typeof useDynamicEffects>['createOfflineEffectsFunction']>;
  createOfflineTrackEffects: ReturnType<
    typeof useTrackDynamicEffects
  >['createOfflineTrackEffectsFunction'];
}

const WamControls: React.FC<WamControlsProps> = ({
  offlineMaster,
  createOfflineTrackEffects,
}) => {
  const arrangement = useArrangement();
  const sources = useArrangementSources(arrangement);
  const totalCount = sources.sources.size;
  const loadedCount = totalCount - sources.pendingCount - sources.failedCount;
  return (
    <>
      <TransportBar>
        <PlayPauseButton />
        <StopButton />
        <LoopButton />
        <ZoomInButton />
        <ZoomOutButton />
        <MasterVolumeControl />
        <AutomaticScrollCheckbox />
        <AudioPosition />
        <ExportWavButton
          label="Export Mix"
          filename="wam-mix"
          effectsFunction={offlineMaster}
          createOfflineTrackEffects={createOfflineTrackEffects}
        />
        <SourceLoadError arrangement={arrangement} />
      </TransportBar>
      <LoadingBadgeFrame>
        <WaveformViewOptions waveHeight={100} barWidth={2} barGap={0}>
          <WaveformRoot>
            <WaveformTimescale />
            <WaveformLoopRegion />
            <WaveformTrackControls width={150} />
            <WaveformTracks />
            <WaveformSelection />
            <WaveformPlayhead />
          </WaveformRoot>
        </WaveformViewOptions>
        <LoadingBadge active={sources.isLoading}>Loading: {loadedCount}/{totalCount}</LoadingBadge>
      </LoadingBadgeFrame>
    </>
  );
};

// ---------------------------------------------------------------------------
// Main example
// ---------------------------------------------------------------------------

export function WamEffectsExample() {
  const { theme } = useDocusaurusTheme();

  // The module-scope configureGlobalContext() call above only runs once per
  // page load — if another audio example already created the global context
  // (e.g. via client-side navigation), it warns-and-ignores and native mode
  // never activates. Read the ACTUAL mode once per mount; it can't change
  // without a reload, so no state/effect is needed.
  const wamActive = wamSupported && isNativeGlobalContext();

  // The arrangement owns the stems and loads their audio: each row is empty
  // until its audio has loaded (a placeholder is drawn only for a clip with a
  // `duration` or peaks)
  const arrangement = useCreateArrangement(() => audioConfigs.map((config) => audioTrack(config)));
  const tracks = useArrangementTracks(arrangement);
  // The track whose rack is shown: the first one to begin with
  const [selectedTrackId, setSelectedTrackId] = useState<string>(
    () => arrangement.getTracks()[0]?.id ?? ''
  );
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const masterFx = useDynamicEffects(256);
  const trackFx = useTrackDynamicEffects();
  const createAdapter = useToneAdapter({
    effects: masterFx.masterEffects,
    trackEffects: trackFx.getTrackEffectsFunction,
    sampleRate: 48000,
  });

  const selectedTrack = tracks.find((t) => t.id === selectedTrackId);
  const selectedTrackName = selectedTrack?.name ?? 'Track';

  // The same function on every call: it reads the chain when the export runs.
  const offlineMaster = masterFx.createOfflineEffectsFunction();

  // Destructure stable callbacks to satisfy exhaustive-deps.
  const { addWamEffect } = masterFx;
  const { addWamEffectToTrack } = trackFx;

  const handleAddWam = useCallback(
    async (url: string, label: string, target: 'master' | 'track') => {
      const trackId = target === 'track' ? selectedTrackId : '';
      if (target === 'track' && !trackId) {
        setStatus({ tone: 'error', text: 'Select a track first.' });
        return;
      }
      const key = target + '::' + url;
      setAddingKey(key);
      setStatus(null);
      try {
        if (target === 'master') {
          await addWamEffect(url);
        } else {
          await addWamEffectToTrack(trackId, url);
        }
        setStatus({
          tone: 'ok',
          text:
            'Loaded "' +
            label +
            '" into ' +
            (target === 'master' ? 'the master chain' : selectedTrackName) +
            '.',
        });
      } catch (err) {
        setStatus({
          tone: 'error',
          text:
            'Could not load "' + label + '": ' + (err instanceof Error ? err.message : String(err)),
        });
      } finally {
        setAddingKey(null);
      }
    },
    [addWamEffect, addWamEffectToTrack, selectedTrackId, selectedTrackName]
  );

  const handleAddError = useCallback((effectId: string, err: unknown) => {
    setStatus({
      tone: 'error',
      text:
        'Could not add "' + effectId + '": ' + (err instanceof Error ? err.message : String(err)),
    });
  }, []);

  return (
    <Container>
      {!wamSupported && (
        <Banner>
          WAM plugins need a browser with native-context support (Chrome, Edge, Safari). The
          built-in Tone.js effects below still work in this browser.
        </Banner>
      )}

      {wamSupported && !wamActive && (
        <Banner>
          Another example already started this page's audio engine in compatibility mode. Reload
          this page to enable WAM plugins.
        </Banner>
      )}

      {status && (
        <StatusLine role={status.tone === 'error' ? 'alert' : 'status'} $tone={status.tone}>
          {status.text}
        </StatusLine>
      )}

      <LibraryBrowser
        wamEnabled={wamActive}
        addingKey={addingKey}
        selectedTrackName={selectedTrackName}
        onAddWam={handleAddWam}
      />

      <RacksRow>
        <MasterRack masterFx={masterFx} onError={handleAddError} />

        <div>
          <Row style={{ marginBottom: 8 }}>
            <span style={{ fontSize: 13, color: 'var(--ifm-color-content-secondary, #666)' }}>
              Track rack:
            </span>
            <Select
              aria-label="Track rack"
              value={selectedTrackId}
              onChange={(e) => setSelectedTrackId(e.target.value)}
            >
              {tracks.map((track) => (
                <option key={track.id} value={track.id}>
                  {track.name}
                </option>
              ))}
            </Select>
          </Row>
          {selectedTrackId && (
            <TrackRack
              trackFx={trackFx}
              trackId={selectedTrackId}
              trackName={selectedTrackName}
              onError={handleAddError}
            />
          )}
        </div>
      </RacksRow>

      <WebAudioProvider
        arrangement={arrangement}
        createAdapter={createAdapter}
        sampleRate={48000}
        samplesPerPixel={512}
        zoomLevels={[256, 512, 1024, 2048, 4096]}
        theme={theme}
        automaticScroll
      >
        <KeyboardShortcuts playback />
        <WamControls
          offlineMaster={offlineMaster}
          createOfflineTrackEffects={trackFx.createOfflineTrackEffectsFunction}
        />
      </WebAudioProvider>
    </Container>
  );
}
