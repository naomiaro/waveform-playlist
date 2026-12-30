import { describe, it, expect } from 'vitest';
import { AdapterErrorInbox } from '../interactions/adapter-error-inbox';

describe('AdapterErrorInbox.during()', () => {
  // An edit can run and reach the adapter inside another one: an abort
  // listener of a source the outer edit let go runs after its delivery.
  it('an edit inside another: each error has the text of its own edit, and is returned by it alone', () => {
    const reported: unknown[] = [];
    const inbox = new AdapterErrorInbox((error, during) => reported.push([error, during]));
    let inner: readonly unknown[] = [];

    const outer = inbox.during('outer', () => {
      inbox.heard(1);
      inner = inbox.during('inner', () => inbox.heard(2));
      inbox.heard(3);
    });
    inbox.flush();

    expect(outer).toEqual([1, 3]);
    expect(inner).toEqual([2]);
    expect(reported).toEqual([
      [1, 'outer'],
      [2, 'inner'],
      [3, 'outer'],
    ]);
  });
});
