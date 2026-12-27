import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listenForPress } from '../interactions/press-listeners';

let element: HTMLElement;
let listening: AbortController;
const log: string[] = [];
let onMove: (e: PointerEvent) => void;

const fire = (type: string, clientX: number, pointerId = 1) =>
  element.dispatchEvent(
    new PointerEvent(type, { clientX, pointerId, buttons: 1, bubbles: true, composed: true })
  );

beforeEach(() => {
  log.length = 0;
  element = document.body.appendChild(document.createElement('div'));
  listening = new AbortController();
  onMove = (e) => void log.push(`move ${e.clientX}`);
  listenForPress(
    element,
    1,
    {
      onMove: (e) => onMove(e),
      onUp: (e) => {
        log.push(`up ${e.clientX}`);
        listening.abort();
      },
      onCancel: () => void log.push('cancel'),
    },
    listening.signal
  );
});
afterEach(() => {
  listening.abort();
  element.remove();
});

describe('the release of a press', () => {
  it('is one last move, and then the end', () => {
    fire('pointermove', 20);
    fire('pointerup', 60);
    expect(log).toEqual(['move 20', 'move 60', 'up 60']);
  });

  it('is no move again where the last one was', () => {
    fire('pointermove', 60);
    fire('pointerup', 60);
    expect(log).toEqual(['move 60', 'up 60']);
  });

  it('of another pointer moves nothing', () => {
    fire('pointerup', 60, 2);
    expect(log.filter((entry) => entry.startsWith('move'))).toEqual([]);
  });

  it('is no end when its last move has ended the press', () => {
    onMove = () => listening.abort();
    fire('pointerup', 60);
    expect(log).toEqual([]);
  });
});
