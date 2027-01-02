import type { SpectrogramCanvasRegistration, ClipId } from '@waveform-playlist/core';
import { viewKey, type ChannelChunkInfo } from './spectrogram-helpers';

/**
 * One view's canvases of a clip (#803): by channel, with the getter for the
 * view's scrolling element its latest canvas registered with.
 */
export interface ViewCanvases {
  getScrollContainer?: () => HTMLElement | null;
  channels: Map<number, ChannelChunkInfo>;
}

/**
 * A canvas as it registered: another registration under its id is another
 * object. `onDrawn` is there until it has been called.
 */
export type RegisteredCanvas = SpectrogramCanvasRegistration;

interface Place {
  clipId: ClipId;
  viewKey: number;
  channelIndex: number;
  canvas: RegisteredCanvas;
}

/**
 * The canvases registered with the provider: by clip, then by view (its
 * number, 0 without one), then by channel, in registration order. A canvas is
 * removed from the place it was added to, found by its id; a view with no
 * canvases left is dropped, and so is a clip with no views.
 */
export class CanvasRegistry {
  private readonly clips = new Map<string, Map<number, ViewCanvases>>();
  private readonly places = new Map<string, Place>();

  hasClip(clipId: ClipId): boolean {
    return this.clips.has(clipId);
  }

  /** The canvas registered under an id now. */
  canvasOf(canvasId: string): RegisteredCanvas | undefined {
    return this.places.get(canvasId)?.canvas;
  }

  canvases(): RegisteredCanvas[] {
    return [...this.places.values()].map(({ canvas }) => canvas);
  }

  viewsOf(clipId: ClipId): ReadonlyMap<number, ViewCanvases> | undefined {
    return this.clips.get(clipId);
  }

  /**
   * True when the id was registered by another canvas that is still
   * registered: two views drawing one clip with the same canvas ids.
   */
  add(reg: SpectrogramCanvasRegistration): boolean {
    const place: Place = {
      clipId: reg.clipId,
      viewKey: viewKey(reg.viewNumber),
      channelIndex: reg.channelIndex,
      canvas: { ...reg },
    };
    const previous = this.places.get(reg.canvasId);
    if (previous && !samePlace(previous, place)) this.remove(reg.canvasId);

    const views = this.clips.get(place.clipId) ?? new Map<number, ViewCanvases>();
    this.clips.set(place.clipId, views);
    const view: ViewCanvases = views.get(place.viewKey) ?? { channels: new Map() };
    views.set(place.viewKey, view);
    // The latest registration's getter: one view, one element.
    if (reg.getScrollContainer) view.getScrollContainer = reg.getScrollContainer;

    const entry = view.channels.get(place.channelIndex) ?? { canvasIds: [], canvasWidths: [] };
    view.channels.set(place.channelIndex, entry);
    const index = entry.canvasIds.indexOf(reg.canvasId);
    if (index >= 0) {
      entry.canvasWidths[index] = reg.widthPx;
    } else {
      entry.canvasIds.push(reg.canvasId);
      entry.canvasWidths.push(reg.widthPx);
    }
    this.places.set(reg.canvasId, place);
    return previous !== undefined && previous.canvas.canvas !== reg.canvas;
  }

  /** False when no canvas has the id. */
  remove(canvasId: string): boolean {
    const place = this.places.get(canvasId);
    if (!place) return false;
    this.places.delete(canvasId);
    const views = this.clips.get(place.clipId)!;
    const view = views.get(place.viewKey)!;
    const entry = view.channels.get(place.channelIndex)!;
    const index = entry.canvasIds.indexOf(canvasId);
    entry.canvasIds.splice(index, 1);
    entry.canvasWidths.splice(index, 1);
    if (entry.canvasIds.length === 0) view.channels.delete(place.channelIndex);
    if (view.channels.size === 0) views.delete(place.viewKey);
    if (views.size === 0) this.clips.delete(place.clipId);
    return true;
  }
}

const samePlace = (a: Place, b: Place) =>
  a.clipId === b.clipId && a.viewKey === b.viewKey && a.channelIndex === b.channelIndex;
