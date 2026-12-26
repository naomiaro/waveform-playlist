import React, { FunctionComponent, useRef, useEffect, useState } from 'react';
import styled from 'styled-components';
import { defaultTheme } from '../wfpl-theme';
import { useVisibleChunkIndices } from '../contexts/ScrollViewport';
import { useClipViewportOrigin } from '../contexts/ClipViewportOrigin';
import { useChunkedCanvasRefs } from '../hooks/useChunkedCanvasRefs';
import { canvasPixels } from '../utils/canvasPixels';
import {
  MAX_CANVAS_WIDTH,
  buildSpectrogramCanvasId,
  parseSpectrogramCanvasId,
  SpectrogramLayers,
  SPECTROGRAM_DRAW_LIMIT_MS,
} from '@waveform-playlist/core';
import type { SpectrogramCanvasRegistration, ClipId } from '@waveform-playlist/core';

interface WrapperProps {
  readonly $index: number;
  readonly $cssWidth: number;
  readonly $waveHeight: number;
}

const Wrapper = styled.div.attrs<WrapperProps>((props) => ({
  style: {
    top: `${props.$waveHeight * props.$index}px`,
    width: `${props.$cssWidth}px`,
    height: `${props.$waveHeight}px`,
  },
}))<WrapperProps>`
  position: absolute;
  /* Shown until the worker has drawn, and where a chunk is not mounted. */
  background: ${(props) =>
    props.theme?.spectrogramBackgroundColor ?? defaultTheme.spectrogramBackgroundColor};
  /* A picture that stays while a trimmed clip is drawn anew can be the longer one. */
  overflow: hidden;
  transform: translateZ(0);
  backface-visibility: hidden;
`;

interface CanvasProps {
  readonly $cssWidth: number;
  readonly $waveHeight: number;
  readonly $left: number;
}

const SpectrogramCanvas = styled.canvas.attrs<CanvasProps>((props) => ({
  style: {
    width: `${props.$cssWidth}px`,
    height: `${props.$waveHeight}px`,
    left: `${props.$left}px`,
  },
}))<CanvasProps>`
  position: absolute;
  top: 0;
  image-rendering: pixelated;
  image-rendering: crisp-edges;
`;

export interface SpectrogramChannelProps {
  /** Visual position index — used for CSS positioning (top offset). */
  index: number;
  /** Audio channel index for canvas ID construction. Defaults to `index` when omitted. */
  channelIndex?: number;
  /** Width in CSS pixels */
  length: number;
  /** Height in CSS pixels */
  waveHeight: number;
  /** Device pixel ratio for sharp rendering */
  devicePixelRatio?: number;
  /** Clip ID used to construct unique canvas IDs */
  clipId: ClipId;
  /** Single-call canvas registration. Receives the transferred OffscreenCanvas + metadata. */
  onCanvasRegister: (reg: SpectrogramCanvasRegistration) => void;
  /**
   * Counterpart for chunk unmount / component unmount, and for a canvas
   * replaced by a new one (a new range or height): called before the new
   * canvas registers under the same id, so each registration has one removal.
   */
  onCanvasUnregister: (canvasId: string) => void;
  /**
   * Where in the audio the drawn clip starts, in samples. Each canvas
   * registers with it, and the provider draws this range instead of the
   * clip's own (the view draws a trim being dragged before the tracks have
   * it). A new value registers new canvases. Omitted: the clip's own.
   */
  offsetSamples?: number;
  /** How much of the audio the drawn clip covers, in samples of its audio buffer. See `offsetSamples`. */
  durationSamples?: number;
  /**
   * The number of the view this channel is drawn in
   * (`usePlaybackControls().getViewNumber(scrollElement)`), read when a
   * canvas registers. It ends the canvas id (`@2`) and is in the
   * registration, so the same clip can be drawn in several views under one
   * provider (#803). `undefined`: an id without a view part.
   */
  getViewNumber?: () => number | undefined;
  /**
   * The view's scrolling element, read when a canvas registers and passed in
   * the registration: the provider draws the chunks that are on screen in
   * that view first. Omitted: the provider's first view.
   */
  getScrollContainer?: () => HTMLElement | null;
}

/** What the canvases of one picture are made for. */
interface SpectrogramPart {
  readonly length: number;
  readonly offsetSamples?: number;
  readonly durationSamples?: number;
  readonly clipId: ClipId;
  readonly channelIndex: number;
  readonly waveHeight: number;
  /** Goes up when the canvases a cleanup released are to be replaced. */
  readonly generation: number;
}

/** The samples of a pixel lie between these: `length` is a whole number of pixels. */
const zoomRange = ({ length, durationSamples = 0 }: SpectrogramPart) => [
  durationSamples / (length + 1),
  length > 1 ? durationSamples / (length - 1) : Infinity,
];

function hasSameZoom(a: SpectrogramPart, b: SpectrogramPart): boolean {
  const [[minA, maxA], [minB, maxB]] = [zoomRange(a), zoomRange(b)];
  return minA <= maxB && minB <= maxA;
}

const layerRules = {
  compare: (from: SpectrogramPart, to: SpectrogramPart) => {
    if (
      from.clipId !== to.clipId ||
      from.channelIndex !== to.channelIndex ||
      from.waveHeight !== to.waveHeight ||
      from.generation !== to.generation
    ) {
      return 'other';
    }
    if (
      from.length === to.length &&
      from.offsetSamples === to.offsetSamples &&
      from.durationSamples === to.durationSamples
    ) {
      return 'same';
    }
    const [hasPlaces, isDrawn] = [
      [from, to].every((p) => p.offsetSamples !== undefined && p.durationSamples),
      from.length > 0 && to.length > 0,
    ];
    return hasPlaces && isDrawn && hasSameZoom(from, to) ? 'part' : 'other';
  },
  shift: (from: SpectrogramPart, to: SpectrogramPart) => {
    const samples = (from.offsetSamples ?? 0) - (to.offsetSamples ?? 0);
    return samples === 0 ? 0 : Math.round((samples * to.length) / (to.durationSamples ?? samples));
  },
} as const;

/**
 * Unregisters each id whose canvas is no longer mounted or was replaced by a
 * new one, and returns the ids that stay registered. The map holds only
 * connected canvases: `useChunkedCanvasRefs` prunes it in a passive effect
 * that runs on every commit, before this component's registration effect.
 */
function releaseUnmounted(
  ids: ReadonlySet<string>,
  canvases: ReadonlyMap<number, HTMLCanvasElement>,
  isCurrent: (canvas: HTMLCanvasElement) => boolean,
  unregister: (canvasId: string) => void
): Set<string> {
  const remaining = new Set<string>();
  for (const id of ids) {
    const parsed = parseSpectrogramCanvasId(id);
    const canvas = parsed ? canvases.get(parsed.chunkIndex) : undefined;
    // Kept only while the canvas at its index is the one registered under it:
    // a canvas mounted in its place (a new range or height) registers after
    // this id is released, so every registration has its own removal.
    if (canvas && isCurrent(canvas)) {
      remaining.add(id);
      continue;
    }
    try {
      unregister(id);
    } catch (err) {
      console.warn(`[spectrogram] unregister failed for ${id}:`, err);
    }
  }
  return remaining;
}

export const SpectrogramChannel: FunctionComponent<SpectrogramChannelProps> = ({
  index,
  channelIndex: channelIndexProp,
  length,
  waveHeight,
  devicePixelRatio = 1,
  clipId,
  onCanvasRegister,
  onCanvasUnregister,
  offsetSamples,
  durationSamples,
  getViewNumber,
  getScrollContainer,
}) => {
  const channelIndex = channelIndexProp ?? index;
  const { canvasRef, canvasMapRef } = useChunkedCanvasRefs();
  // A set: a canvas whose key changes remounts and registers again under the
  // same id, and the id must be unregistered once (#856).
  const registeredIdsRef = useRef<ReadonlySet<string>>(new Set());
  const transferredCanvasesRef = useRef<WeakSet<HTMLCanvasElement>>(new WeakSet());
  const onCanvasRegisterRef = useRef(onCanvasRegister);
  const onCanvasUnregisterRef = useRef(onCanvasUnregister);
  // Read at registration; a new identity registers nothing again.
  const getViewNumberRef = useRef(getViewNumber);
  const getScrollContainerRef = useRef(getScrollContainer);
  // Set by a cleanup that released the canvases. When the effects run again on
  // the same component (StrictMode's simulated remount, an <Activity> reveal,
  // Fast Refresh), the generation goes up: it is in the canvas key, so fresh
  // canvases mount and register (a transferred canvas cannot be handed over a
  // second time).
  const releasedRef = useRef(false);
  const [generation, setGeneration] = useState(0);

  // The part the clip has now. The canvases are made for `part`, the one drawn
  // or being drawn, which can be an earlier one: see `SpectrogramLayers`.
  const target: SpectrogramPart = {
    length,
    offsetSamples,
    durationSamples,
    clipId,
    channelIndex,
    waveHeight,
    generation,
  };
  const [storedLayers, setLayers] = useState(() => new SpectrogramLayers(target, layerRules));
  const layers = storedLayers.show(target);
  if (layers !== storedLayers) setLayers(layers);
  const { id: layerId, part } = layers.top;

  const clipOriginX = useClipViewportOrigin();
  const visibleChunkIndices = useVisibleChunkIndices(
    part.length,
    MAX_CANVAS_WIDTH,
    clipOriginX + layerRules.shift(part, target)
  );

  const { isWaiting } = layers;
  useEffect(() => {
    if (!isWaiting) return;
    const timer = setTimeout(
      () => setLayers((current) => current.expired(layerId)),
      SPECTROGRAM_DRAW_LIMIT_MS
    );
    return () => clearTimeout(timer);
  }, [isWaiting, layerId]);

  useEffect(() => {
    onCanvasRegisterRef.current = onCanvasRegister;
  }, [onCanvasRegister]);

  useEffect(() => {
    onCanvasUnregisterRef.current = onCanvasUnregister;
  }, [onCanvasUnregister]);

  // Before the registration effect below, which reads them (effects run in order).
  useEffect(() => {
    getViewNumberRef.current = getViewNumber;
    getScrollContainerRef.current = getScrollContainer;
  });

  // Clean up stale canvases, then transfer new ones to the spectrogram provider.
  useEffect(() => {
    if (!clipId) return;
    // A cleanup released the canvases and the effect below is about to replace
    // them: registering one now would be undone at once (#856).
    if (releasedRef.current) return;

    const unregister = onCanvasUnregisterRef.current;
    const register = onCanvasRegisterRef.current;
    const viewNumber = getViewNumberRef.current?.();
    const viewGetter = getScrollContainerRef.current;

    // Step 1: Drop registrations for canvases that have unmounted.
    const remaining = releaseUnmounted(
      registeredIdsRef.current,
      canvasMapRef.current,
      (canvas) =>
        transferredCanvasesRef.current.has(canvas) && canvas.dataset.layer === String(layerId),
      unregister
    );

    // Step 2: Transfer newly mounted canvases.
    for (const [canvasIdx, canvas] of canvasMapRef.current.entries()) {
      if (transferredCanvasesRef.current.has(canvas)) continue;
      setLayers((current) => current.registered(layerId, canvasIdx));

      const canvasId = buildSpectrogramCanvasId({
        clipId: part.clipId,
        channelIndex: part.channelIndex,
        chunkIndex: canvasIdx,
        ...(viewNumber !== undefined ? { viewNumber } : {}),
      });

      let offscreen: OffscreenCanvas;
      try {
        offscreen = canvas.transferControlToOffscreen();
      } catch (err) {
        console.warn(`[spectrogram] transferControlToOffscreen failed for ${canvasId}:`, err);
        continue;
      }
      // Mark transferred immediately — transferControlToOffscreen is irreversible.
      transferredCanvasesRef.current.add(canvas);

      const widthPx = Math.min(part.length - canvasIdx * MAX_CANVAS_WIDTH, MAX_CANVAS_WIDTH);

      try {
        register({
          canvasId,
          canvas: offscreen,
          clipId: part.clipId,
          channelIndex: part.channelIndex,
          chunkIndex: canvasIdx,
          widthPx,
          heightPx: part.waveHeight,
          ...(part.offsetSamples !== undefined ? { offsetSamples: part.offsetSamples } : {}),
          ...(part.durationSamples !== undefined ? { durationSamples: part.durationSamples } : {}),
          onDrawn: () => setLayers((current) => current.drawn(layerId, canvasIdx)),
          ...(viewNumber !== undefined ? { viewNumber } : {}),
          ...(viewGetter ? { getScrollContainer: viewGetter } : {}),
        });
        remaining.add(canvasId);
      } catch (err) {
        console.warn(`[spectrogram] register failed for ${canvasId}:`, err);
      }
    }
    registeredIdsRef.current = remaining;
  }, [canvasMapRef, clipId, part, layerId, visibleChunkIndices]);

  // Every cleanup releases every canvas: React runs it for an unmount, StrictMode's
  // simulated unmount, an <Activity> hide and Fast Refresh, and after a hide it
  // may be the last one (a channel deleted while hidden runs no cleanup). When the
  // effects run again, new canvases are mounted for the ones released (#856).
  useEffect(() => {
    if (releasedRef.current) {
      releasedRef.current = false;
      setGeneration((g) => g + 1);
    }
    return () => {
      const unregister = onCanvasUnregisterRef.current;
      for (const id of registeredIdsRef.current) {
        try {
          unregister(id);
        } catch (err) {
          console.warn(`[spectrogram] unregister failed for ${id}:`, err);
        }
      }
      registeredIdsRef.current = new Set();
      releasedRef.current = true;
    };
  }, []);

  // The canvases of each layer: those of the top one that are on screen, and
  // what the layers under it still show.
  const canvases = layers.shown.flatMap(({ layer, left, chunks }) => {
    const isTop = layer.id === layerId;
    return (isTop ? visibleChunkIndices : chunks).map((i) => {
      const chunkLeft = i * MAX_CANVAS_WIDTH;
      const currentWidth = Math.min(layer.part.length - chunkLeft, MAX_CANVAS_WIDTH);
      return (
        <SpectrogramCanvas
          // A transferred canvas cannot be resized or registered again from
          // here, and the provider renders at the height and the range a canvas
          // registered with: each layer has canvases of its own.
          key={`${layer.id}-${i}`}
          $cssWidth={currentWidth}
          $left={left + chunkLeft}
          width={canvasPixels(currentWidth, devicePixelRatio)}
          height={canvasPixels(waveHeight, devicePixelRatio)}
          $waveHeight={waveHeight}
          data-index={i}
          data-layer={layer.id}
          ref={isTop ? canvasRef : undefined}
        />
      );
    });
  });

  return (
    <Wrapper aria-hidden="true" $index={index} $cssWidth={length} $waveHeight={waveHeight}>
      {canvases}
    </Wrapper>
  );
};
