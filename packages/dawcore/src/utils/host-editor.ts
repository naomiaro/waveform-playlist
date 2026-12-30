/**
 * The `<daw-editor>` around a data element or control, found by
 * `closest('daw-editor')`. Before `<daw-editor>` is defined (a page that
 * defines the other elements in an earlier script, or whose editor script
 * loads later) that is a plain element without the editor's methods (#981).
 * It counts as no editor: a call warns or throws as with none, and an
 * element that holds the editor waits for the definition
 * (`whenEditorDefined`).
 *
 * Duck-typed on a method the caller needs, as `linkHostOf` and
 * `trackControlHostOf` are: an editor defined but not upgraded (in a tree
 * outside the document) has none of its methods either.
 */
export function hostEditorOf<T extends object>(el: Element, method: keyof T & string): T | null {
  const editor = el.closest('daw-editor') as (Element & Partial<T>) | null;
  return editor && typeof editor[method] === 'function' ? (editor as unknown as T) : null;
}

/** True when `el` is inside a `<daw-editor>` that is not defined yet. */
export function editorNotDefinedYet(el: Element): boolean {
  return el.closest('daw-editor') !== null && customElements.get('daw-editor') === undefined;
}

/** Why `hostEditorOf` found no editor, for a warning or an error. */
export function missingEditorText(el: Element): string {
  return editorNotDefinedYet(el)
    ? 'its parent <daw-editor> is not defined yet'
    : 'no parent <daw-editor>';
}

/**
 * Runs `onDefined` once `<daw-editor>` is defined, unless `signal` (the
 * caller's connection) is aborted first. For an element that resolved its
 * editor while it was plain.
 */
export function whenEditorDefined(signal: AbortSignal, onDefined: () => void): void {
  customElements.whenDefined('daw-editor').then(
    () => {
      if (!signal.aborted) onDefined();
    },
    () => {}
  );
}

/**
 * The `<daw-editor>` an editor is inside, if any (#1226): its nearest
 * ancestor of that tag, looking through shadow roots to their hosts, so an
 * editor rendered by a component placed in another editor is found too.
 * By tag name: an ancestor editor not defined yet counts.
 */
export function enclosingEditorOf(editor: Element): Element | null {
  let node: Node | null = editor.parentNode;
  while (node) {
    if (node instanceof Element && node.localName === 'daw-editor') return node;
    node = node instanceof ShadowRoot ? node.host : node.parentNode;
  }
  return null;
}
