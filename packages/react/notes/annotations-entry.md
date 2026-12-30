# The `annotations` Entry (`@dawcore/react/annotations`)

Folder: `packages/react/src/annotations`. A path below that starts with `src/` is from `packages/react`.

## Annotation Integration Context

**Pattern:** The provider entries define an interface + context, this entry provides implementation via a Provider component.

**Flow:** The provider entries define `AnnotationIntegrationContext` → this entry creates `AnnotationProvider` that supplies components/functions → the view's components read the context. What each does without `<AnnotationProvider>`:

- `WaveformAnnotationBoxes` (through the internal `AnnotationBoxes`, plain `use`): draws nothing, silently. Also nothing when there are no annotations.
- `AnnotationList` (plain `use`): returns `null` first when there are no annotations; with annotations and no provider it returns `null` and writes one development warning (`warnOnce`).
- `ContinuousPlayCheckbox`, `LinkEndpointsCheckbox`, `EditableCheckbox` (`src/annotations/components/AnnotationCheckboxes.tsx`) and `DownloadAnnotationsButton`: work. They live in THIS entry, are not in the integration, and read the provider entries' `useAnnotationOptions()`, `usePlaybackControls()` and `useAnnotations()`; without a playlist provider those hooks throw. They have no controlled form. The integration (`AnnotationIntegration`) is `parseAeneas`, `serializeAeneas`, `AnnotationText`, `AnnotationBox`, `AnnotationBoxesWrapper`: what the library's own views draw.

**Throwing Context Hooks (Kent C. Dodds Pattern):**
`useAnnotationIntegration()` throws if used without the provider. This follows the [Kent C. Dodds context pattern](https://kentcdodds.com/blog/how-to-use-react-context-effectively) — fail fast with a clear error instead of silently rendering nothing. It is exported for consumers; no component of the library calls it.

```typescript
// A consumer component that cannot work without <AnnotationProvider>: throws when it is missing
const integration = useAnnotationIntegration();

// The parts of a view that must render with or without annotations
// (AnnotationBoxes, AnnotationList) read the context with use() directly and get null when absent
const annotationIntegration = use(AnnotationIntegrationContext);
```

**Location:** `packages/react/src/AnnotationIntegrationContext.tsx`

## Annotation Provider Pattern

**The annotation store is the one owner.** The app makes an `AnnotationStore` (core's `createAnnotationStore`, the main entry's `useCreateAnnotationStore`) and passes it as either provider's `annotationStore`; `annotationList` holds only the three options. Every write is `store.set` / `store.update` on the store's current list; nothing in the library keeps a copy it writes back. Without the prop there are no annotations and the writers do nothing.

`AnnotationText` takes `store?: AnnotationStore` (no callback): text and control edits call `store.update` and find their row by id in `current`, not by the drawn index; an id edit calls `store.rename` (the store tells its subscribers it was a rename, so the provider's selection follows the annotation), and `store.update` when an app's own store has no `rename`. `annotations` stays what it draws (under the provider, `AnnotationList` passes the list with a drag in progress applied, which differs from the store during a drag). Without `store` it is read-only: no editable field, no controls. The id field refuses an empty id and a duplicate (nothing written, the stored id shown again); a text blur with unchanged text returns `current`, so no subscriber is told; a field whose edit was not stored is reset to the stored text. A held Enter runs a control's `action` once, unless it has `repeats`. A control's `action` runs through `src/annotations/utils/runAnnotationAction.ts`: copies of the array and of each annotation with its `lines` (the store's objects are frozen in development and actions change them in place), `index` = position in `current`, and copies equal to their original are swapped back for it so untouched rows keep their object.

**A row's React key is not the annotation's id** (`src/annotations/utils/useRowKeys.ts`): the id can be edited in the row itself, and a key that changes replaces the row with the focus in it. The keys are numbers given out in order, and an id edit moves the number to the new id. Not the first id as the key: an annotation added later under that id would get the same key. The row focus is in (`enteredRowKey`) is held by that key too, never by the id the page shows: in Firefox the focus after an id edit's blur comes before React has drawn the new id. A rename made outside the list (the app calls `store.rename`) still replaces the row; `useAnnotationKeyboardControls` then focuses the renamed row, so an edit open in one of its fields ends. An id that `beforeChange` stores in another form than it was typed keeps its row (`idAfterEdit` finds the new id at the same times), though the store does not report a rename then and the selection is cleared.

The three options (`editable`, `linkEndpoints`, `isContinuousPlay`) are provider state that follows the prop (`useFollowedOption` in `packages/react/src/providerInternals/useAnnotationState.ts`); the view and the controls read them with `useAnnotationOptions()` under both providers.

```typescript
const annotationStore = useCreateAnnotationStore(() => initialAnnotations);
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter} annotationStore={annotationStore} annotationList={{ editable: true }}>
```

**dnd-kit:** the Feedback plugin on the annotation resize handles is in the project skill `dnd-kit`, "Annotation resize handles".
