/**
 * The axe violations of the example pages that wait for a fix, each against the
 * open issue for it; empty when there are none. `e2e/axe.spec.ts` fails on a violation no entry
 * matches, and on an entry, or one of its selectors or colour pairs, that
 * matches nothing on a page it names: the PR that fixes an issue removes its
 * entries, or the pages, selectors or pairs it fixed.
 *
 * Add an entry only for an open issue that describes the violation (skill
 * `accessibility`: search the open issues, and put a finding on an existing
 * subject into that issue's body). A new page with an old violation gets its
 * name added to the entry's `pages`.
 *
 * A node matches an entry when the rule is the same, the page is in `pages`,
 * the element matches one of `selectors` (when given) and axe reports one of
 * `colors` for it (when given). `colors` is for `color-contrast`: a pair
 * names a colour of a theme or a page, whichever element draws it. Every
 * selector and every pair must match on every page the entry names, so an
 * alternative found on only some pages is an entry of its own.
 *
 * An entry names a kind of failure on a page, not each element: another element
 * that matches its selectors or a listed colour pair, on a page the entry names,
 * passes. That is the same defect, and the issue's
 * fix removes all of them; counting elements would fail whenever a page gains
 * a track. Keep selectors as narrow as the defect, so a different cause on
 * the same page cannot hide behind an entry.
 */

/** A React example route, as `AREAS.react.routes` lists it, or a dawcore-native page file. */
export type PageName = `/examples/${string}` | `${string}.html`;

/** The surface a page belongs to: the Docusaurus site or the dawcore-native example. */
export type Surface = 'react' | 'webcomponents';

export interface ColorPair {
  readonly fg: string;
  readonly bg: string;
}

export interface KnownViolation {
  /** The axe rule id; its page is https://dequeuniversity.com/rules/axe/4.14/<rule>. */
  readonly rule: string;
  /** The open issue that fixes it. */
  readonly issue: number;
  /** What fails, in a few words, for the failure message. */
  readonly what: string;
  /** CSS selectors, any of which the failing element matches (tested inside the element's own shadow root). */
  readonly selectors?: readonly string[];
  /** `color-contrast` only: text and background colours axe reports, lowercase `#rrggbb`; any pair matches. */
  readonly colors?: readonly ColorPair[];
  /** The pages it is on, or every page of one surface but those in `except`. */
  readonly pages:
    | readonly PageName[]
    | { readonly all: Surface; readonly except?: readonly PageName[] };
}

export const KNOWN: readonly KnownViolation[] = [];
