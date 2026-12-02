/**
 * A <daw-clip> not defined yet when its <daw-track> entered arrives from its
 * own event once defined (#981). It is part of the page's load, so it gets
 * the page tracks' history rule (maintainer's choice, #989): entering an
 * empty history it makes no undo step; after an edit (or with something to
 * redo) it is one, like any append. The mark is dropped when the rule uses
 * it, when the clip is read upgraded, when the element leaves the editor and
 * when the editor disconnects: an element put back later by a script (also
 * after the app cleared the history) is an ordinary append.
 *
 * MIDI tracks: happy-dom calls no attributeChangedCallback at an upgrade
 * (notes/testing.md), so a late clip's properties get no values from its
 * attributes, and an empty MIDI clip is valid there (on an audio track it
 * would be refused for having no source). The Chromium run with sources is
 * e2e/dawcore-editor-defined-late.spec.ts (`?clip-late`).
 *
 * A file of its own, run in order: <daw-clip> is defined once, in
 * beforeAll, after every editor below was set up (skill unit-testing).
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { createArrangement, type Arrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';
import '../elements/daw-track';
import '../elements/daw-editor';
import type { DawEditorElement } from '../elements/daw-editor';
import type { DawTrackElement } from '../elements/daw-track';
import { makeFakeAdapter } from './helpers/editor-harness';

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 20));
const adapter = () => makeFakeAdapter().adapter as unknown as DawEditorElement['adapter'];

interface LateClipEditor {
  editor: DawEditorElement;
  track: DawTrackElement;
  clip: HTMLElement;
}

/** An editor holding one MIDI track with one plain <daw-clip>, in the document. */
function lateClipEditor(): LateClipEditor {
  const editor = document.createElement('daw-editor') as DawEditorElement;
  editor.innerHTML = '<daw-track name="Keys" kind="midi"><daw-clip></daw-clip></daw-track>';
  document.body.appendChild(editor);
  const track = editor.querySelector('daw-track') as DawTrackElement;
  return { editor, track, clip: track.querySelector('daw-clip') as HTMLElement };
}

const clipCount = (editor: DawEditorElement, index = 0) =>
  editor.arrangement.getTracks()[index].clips.length;

/** A late-clip editor with a second, empty MIDI track to move the clip into. */
function twoTrackEditor(): LateClipEditor & { other: DawTrackElement } {
  const late = lateClipEditor();
  const other = document.createElement('daw-track') as DawTrackElement;
  other.setAttribute('name', 'Other');
  other.setAttribute('kind', 'midi');
  late.editor.appendChild(other);
  return { ...late, other };
}

/**
 * The app takes the clip out of the arrangement and clears the history; the
 * page then moves the element into the other track. No track holds its clip,
 * so the move reaches the late-clip rule: with a mark left over it would make
 * no undo step.
 */
async function takeOutAndMove(late: LateClipEditor & { other: DawTrackElement }) {
  const clipId = (late.clip as unknown as { clipId: string }).clipId;
  late.editor.arrangement.removeClip(late.track.trackId, clipId);
  late.editor.arrangement.clearHistory();
  late.other.appendChild(late.clip);
  await nextTask();
}

let atLoad: LateClipEditor;
let afterEdit: LateClipEditor;
let afterUndo: LateClipEditor;
let removedPlain: LateClipEditor;
let waiting: LateClipEditor;
let handedIn: LateClipEditor;
let handed: Arrangement;
let usedThenMoved: LateClipEditor & { other: DawTrackElement };
let readUpgraded: LateClipEditor & { other: DawTrackElement };
let reparented: LateClipEditor;

beforeAll(async () => {
  vi.stubGlobal('devicePixelRatio', 1);
  expect(customElements.get('daw-clip')).toBeUndefined();

  atLoad = lateClipEditor();
  afterEdit = lateClipEditor();
  afterUndo = lateClipEditor();
  removedPlain = lateClipEditor();
  handedIn = lateClipEditor();
  usedThenMoved = twoTrackEditor();
  reparented = lateClipEditor();
  for (const { editor } of [
    atLoad,
    afterEdit,
    afterUndo,
    removedPlain,
    handedIn,
    usedThenMoved,
    reparented,
  ]) {
    editor.adapter = adapter();
  }
  // No adapter: its track waits; listing it reads (and marks) the plain clip.
  waiting = lateClipEditor();
  readUpgraded = twoTrackEditor();
  await nextTask();
  expect(waiting.editor.tracks).toHaveLength(1);
  expect(readUpgraded.editor.tracks).toHaveLength(2);
  // Detached, the page removes its plain clip; the observer is off.
  reparented.editor.remove();
  reparented.clip.remove();
  document.body.appendChild(reparented.editor);
  reparented.editor.adapter = adapter();

  // A user edit after load: something to undo.
  afterEdit.editor.updateTrack(afterEdit.track.trackId, { volume: 0.5 });
  // An edit undone: nothing to undo, something to redo.
  afterUndo.editor.updateTrack(afterUndo.track.trackId, { volume: 0.5 });
  afterUndo.editor.undo();
  // A plain clip the page removes after its track entered.
  removedPlain.clip.remove();
  // A handed-in arrangement with history of its own; the late clip belongs to
  // the editor's own arrangement (the children declare it).
  handed = createArrangement({
    tracks: [{ ...createTrack({ name: 'Handed', clips: [] }), id: 'handed-1' }],
  });
  handed.setTrackVolume('handed-1', 0.5);
  handedIn.editor.arrangement = handed;

  await import('../elements/daw-clip');
  await nextTask();
});

afterAll(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('a <daw-clip> defined after its track entered', () => {
  it('makes no undo step when it enters an empty history', () => {
    expect(clipCount(atLoad.editor)).toBe(1);
    expect(atLoad.editor.canUndo).toBe(false);
  });

  it('is an undo step after a user edit, which stays undoable', () => {
    expect(clipCount(afterEdit.editor)).toBe(1);
    expect(afterEdit.editor.canUndo).toBe(true);
    afterEdit.editor.undo();
    expect(clipCount(afterEdit.editor)).toBe(0);
    expect(afterEdit.editor.canUndo).toBe(true); // the volume edit
  });

  it('is an undo step when there is something to redo', () => {
    expect(clipCount(afterUndo.editor)).toBe(1);
    expect(afterUndo.editor.canUndo).toBe(true);
  });

  it('enters the own arrangement without touching a handed-in one', () => {
    expect(handed.canUndo).toBe(true);
    handedIn.editor.arrangement = null;
    expect(clipCount(handedIn.editor)).toBe(1);
    expect(handedIn.editor.canUndo).toBe(false);
  });

  it('removed while plain, then put back by a script, is an undo step', async () => {
    expect(clipCount(removedPlain.editor)).toBe(0);
    removedPlain.track.appendChild(removedPlain.clip);
    await nextTask();
    expect(clipCount(removedPlain.editor)).toBe(1);
    expect(removedPlain.editor.canUndo).toBe(true);
  });

  it('read while its track waited, then put back by a script after entry, is an undo step', async () => {
    waiting.clip.remove();
    waiting.editor.adapter = adapter();
    await nextTask();
    expect(clipCount(waiting.editor)).toBe(0);
    expect(waiting.editor.canUndo).toBe(false);
    waiting.track.appendChild(waiting.clip);
    await nextTask();
    expect(clipCount(waiting.editor)).toBe(1);
    expect(waiting.editor.canUndo).toBe(true);
  });

  it('used by its arrival, then moved after the app took it out and cleared the history, is an undo step', async () => {
    expect(clipCount(usedThenMoved.editor)).toBe(1);
    expect(usedThenMoved.editor.arrangement.canUndo).toBe(false);
    await takeOutAndMove(usedThenMoved);
    expect(clipCount(usedThenMoved.editor, 1)).toBe(1);
    expect(usedThenMoved.editor.arrangement.canUndo).toBe(true);
  });

  it('read upgraded at its entry, then moved after the app took it out, is an undo step', async () => {
    // Marked while its track waited; defined before the track entered.
    readUpgraded.editor.adapter = adapter();
    await nextTask();
    expect(clipCount(readUpgraded.editor)).toBe(1);
    await takeOutAndMove(readUpgraded);
    expect(clipCount(readUpgraded.editor, 1)).toBe(1);
    expect(readUpgraded.editor.arrangement.canUndo).toBe(true);
  });

  it('removed while the editor was detached, then put back by a script, is an undo step', async () => {
    expect(clipCount(reparented.editor)).toBe(0);
    expect(reparented.editor.arrangement.canUndo).toBe(false);
    reparented.track.appendChild(reparented.clip);
    await nextTask();
    expect(clipCount(reparented.editor)).toBe(1);
    expect(reparented.editor.arrangement.canUndo).toBe(true);
  });

  it('a clip a script appends after load is an undo step, as before', async () => {
    const appended = document.createElement('daw-clip');
    appended.setAttribute('start', '5');
    appended.setAttribute('duration', '1');
    atLoad.track.appendChild(appended);
    await nextTask();
    expect(clipCount(atLoad.editor)).toBe(2);
    expect(atLoad.editor.canUndo).toBe(true);
  });
});
