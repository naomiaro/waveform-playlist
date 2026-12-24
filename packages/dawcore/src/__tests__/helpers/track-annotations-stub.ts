import { vi } from 'vitest';
import { createAnnotationId } from '@waveform-playlist/core';
import type { AnnotationData } from '@waveform-playlist/core';
import { TrackAnnotations } from '../../annotations/track-annotations';
import type { AnnotationChild } from '../../annotations/track-annotations';

/**
 * A stand-in for <daw-annotation> (tests of the owner alone): its declaration
 * comes from its attributes and text. vitest gives each test file its own registry, so
 * each file that imports this module defines it once.
 */
export class StubAnnotation extends HTMLElement implements AnnotationChild {
  readonly generatedId = createAnnotationId();
  detachedFlag = false;

  declaredData(): AnnotationData {
    const text = (this.textContent ?? '').trim();
    const data: AnnotationData = {
      id: this.id || this.generatedId,
      start: Number(this.getAttribute('start') ?? 0),
      end: Number(this.getAttribute('end') ?? 0),
      lines: text.length > 0 ? text.split('\n') : [''],
    };
    const startTick = this.getAttribute('start-tick');
    const endTick = this.getAttribute('end-tick');
    if (startTick !== null) data.startTick = Number(startTick);
    if (endTick !== null) data.endTick = Number(endTick);
    return data;
  }

  _setDetached(on: boolean): void {
    this.detachedFlag = on;
  }
}
if (!customElements.get('daw-annotation')) customElements.define('daw-annotation', StubAnnotation);

export function ann(id: string | null, start: number, end: number, text = 'text'): StubAnnotation {
  const el = new StubAnnotation();
  if (id !== null) el.id = id;
  el.setAttribute('start', String(start));
  el.setAttribute('end', String(end));
  el.textContent = text;
  return el;
}

export function track(...children: Element[]): { host: HTMLDivElement; owner: TrackAnnotations } {
  const host = document.createElement('div');
  host.append(...children);
  return { host, owner: new TrackAnnotations(host) };
}

export const ids = (owner: TrackAnnotations): string[] => owner.list().map((a) => a.id);

export function useTimers(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
}

/**
 * An element's state as its reads show it: 'live' when it reads live values (linked,
 * or waiting with a stash), 'detached' when its track refused it, else 'pending'.
 */
export function linkState(owner: TrackAnnotations, el: Element): 'live' | 'detached' | 'pending' {
  if (owner.liveData(el) !== null) return 'live';
  return (el as StubAnnotation).detachedFlag ? 'detached' : 'pending';
}
