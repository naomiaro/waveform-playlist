import React, { useCallback, useEffect, useId, useState, useSyncExternalStore } from 'react';
import { endlessTimelineEnd } from '@waveform-playlist/core';
import {
  useAnnotations,
  useCurrentTime,
  useIsPlaying,
  usePlaybackRefs,
} from '../contexts/providerContexts';
import { isPositiveFinite } from '@waveform-playlist/core';

/**
 * What the multitrack view is drawn to past its audio (#851): the timeline
 * has no end. The reach is the further of the visible right edge and the
 * playhead, in seconds; the view is drawn to `endlessTimelineEnd(reach,
 * visible)` (core), one to two visible widths past it, and to the end of the
 * furthest annotation. Both change rarely: the store holds the raw values and
 * the root reads one number through `useSyncExternalStore`, so it renders
 * when a step is crossed and not on every scroll event or frame.
 */
interface ReachStore {
  subscribe: (listener: () => void) => () => void;
  read: () => { rightEdge: number; playhead: number; annotationsEnd: number };
  set: (field: 'rightEdge' | 'playhead' | 'annotationsEnd', seconds: number) => void;
}

function createReachStore(): ReachStore {
  let state = { rightEdge: 0, playhead: 0, annotationsEnd: 0 };
  const listeners = new Set<() => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read: () => state,
    set(field, seconds) {
      const value = isPositiveFinite(seconds) ? seconds : 0;
      if (state[field] === value) return;
      state = { ...state, [field]: value };
      listeners.forEach((listener) => listener());
    },
  };
}

/**
 * The end, in seconds, the endless part of the view asks for (0 before the
 * container is measured), and the store its tracker writes to. The visible
 * right edge is read here, from the scroll container's scroll events and
 * after every change of zoom or width (a passive effect: it runs after the
 * provider's zoom anchor has set the new scroll position).
 */
export function useEndlessTimeline(
  scrollContainer: HTMLElement | null,
  containerWidth: number,
  samplesPerPixel: number,
  sampleRate: number
): { endSeconds: number; store: ReachStore } {
  const [store] = useState(createReachStore);
  const secondsPerPixel = sampleRate > 0 ? samplesPerPixel / sampleRate : 0;
  const visibleSeconds = containerWidth * secondsPerPixel;

  useEffect(() => {
    if (!scrollContainer || secondsPerPixel <= 0) return;
    const readRightEdge = () =>
      store.set(
        'rightEdge',
        (scrollContainer.scrollLeft + scrollContainer.clientWidth) * secondsPerPixel
      );
    readRightEdge();
    scrollContainer.addEventListener('scroll', readRightEdge, { passive: true });
    return () => scrollContainer.removeEventListener('scroll', readRightEdge);
  }, [scrollContainer, secondsPerPixel, containerWidth, store]);

  const getEnd = useCallback(() => {
    const { rightEdge, playhead, annotationsEnd } = store.read();
    if (visibleSeconds <= 0) return annotationsEnd;
    const end = endlessTimelineEnd(Math.max(rightEdge, playhead), visibleSeconds);
    // On whole pixels, and half a pixel over: a step of widths in seconds can
    // come out a hair under its pixel (2399.9999…), and the frame floors the
    // drawn width.
    const endPixels = Math.round(end / secondsPerPixel);
    return Math.max((endPixels + 0.5) * secondsPerPixel, annotationsEnd);
  }, [store, visibleSeconds, secondsPerPixel]);
  const endSeconds = useSyncExternalStore(store.subscribe, getEnd, getEnd);
  return { endSeconds, store };
}

/**
 * Writes the playhead and the annotations' end into the store. A component
 * of its own, rendering nothing, so that a seek, a play and an annotation
 * edit render it and not the root.
 */
export const EndlessTimelineTracker: React.FC<{ store: ReachStore }> = ({ store }) => {
  const frameCallbackId = useId();
  const { isPlaying } = useIsPlaying();
  const { currentTime } = useCurrentTime();
  const { annotations } = useAnnotations();
  const { registerFrameCallback, unregisterFrameCallback } = usePlaybackRefs();

  useEffect(() => {
    if (!isPlaying) {
      store.set('playhead', currentTime);
      return;
    }
    registerFrameCallback(frameCallbackId, ({ time }) => store.set('playhead', time));
    return () => unregisterFrameCallback(frameCallbackId);
  }, [
    isPlaying,
    currentTime,
    store,
    frameCallbackId,
    registerFrameCallback,
    unregisterFrameCallback,
  ]);

  useEffect(() => {
    store.set(
      'annotationsEnd',
      annotations.reduce((end, annotation) => Math.max(end, annotation.end), 0)
    );
  }, [annotations, store]);

  return null;
};
