import type { ArrangementTrack } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';

export type SelectionStep = { readonly name: string } & Readonly<Record<string, unknown>>;

/**
 * What a sequence does to an editor, and reads from it. A method that returns
 * nothing must let no timer run: a choice that waits would land too early.
 */
export interface SelectionEditor {
  choose(id: string | null): void;
  /** Choose it when the event that is being handled is over. */
  chooseAfterEvent(id: string): void;
  /** Wait until such a choice has landed. */
  eventEnds(): Promise<void>;
  /** Run a change of the arrangement. */
  edit(change: () => void): void;
  leave(): void;
  /** `withEngine`: an editor that needs a new adapter for an engine is given one. */
  comeBack(options: { readonly withEngine: boolean }): Promise<void>;
  newEngine(): Promise<void>;
  /** `inEngine` is `undefined` while there is no engine, or when it is not compared. */
  look(): { readonly selected: string | null; readonly inEngine: string | null | undefined };
}

export interface SelectionDifference {
  readonly want: string | null;
  readonly selected: string | null;
  readonly inEngine: string | null | undefined;
  readonly done: string;
}

export const SEQUENCE_TRACK_IDS: readonly string[];

/** Sequences written out, which the random ones seldom reach. */
export const FIXED_SELECTION_SEQUENCES: readonly (readonly SelectionStep[])[];

/** An app that answers a change with another one; see `createAnswers`. */
export interface SelectionAnswers {
  /** Call `give` from inside the delivery of the next change. */
  toNext(give: () => void): void;
  forget(): void;
}

/** Call it before the editor is given the arrangement: its app is then told first. */
export function createAnswers(arrangement: Arrangement): SelectionAnswers;

export function selectionSequence(
  seed: number,
  options?: { readonly length?: number }
): readonly SelectionStep[];

export function compareSelections(
  sequence: readonly SelectionStep[],
  options: {
    readonly arrangement: Arrangement;
    readonly answers: SelectionAnswers;
    readonly makeTrack: (id: string) => ArrangementTrack;
    readonly editor: SelectionEditor;
  }
): Promise<SelectionDifference | null>;
