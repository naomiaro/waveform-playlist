---
'@waveform-playlist/core': minor
'@dawcore/components': patch
---

The effect registry moves to `@waveform-playlist/core`, so one `registerEffect()` call serves `<daw-editor>` and the React effects hooks: `registerEffect`, `getEffectDefinitions`, `createEffectInstance`, and the types `NativeEffectDefinition`, `NativeEffectInstance` and `EffectParamDef` (new optional `label`). New with them: `unregisterEffect`, `prepareEffect`, `ensureEffectPrepared`, `needsPrepare`, the type `CreatedNativeEffect`, and an optional async `prepare(audioContext)` hook on a definition. The registry is kept on `globalThis`, so two installed copies of core share it. `NativeEffectInstance.output` has a stated contract: the host owns every connection out of `output` and disconnects all of them when it rewires the chain, so an effect must not connect `output` to anything inside itself. `createEffectInstance` disposes an instance whose initial `applyParams` throws.

**Breaking for `@dawcore/components`:** it no longer exports `registerEffect`, `getEffectDefinitions`, `createEffectInstance`, or the types `EffectDefinition`, `EffectInstance` and `EffectParamDef`. Import them from `@waveform-playlist/core` (`EffectDefinition` is now `NativeEffectDefinition`, `EffectInstance` is `NativeEffectInstance`). The `native-*` built-ins are still registered when `@dawcore/components` is imported, each only when that name is not already registered (an earlier registration is kept, with no overwrite warning). New element method: `editor.prepareEffect(type)`, which runs a type's `prepare` hook on the editor's audio context.

`NativeEffectDefinition` has an optional `builtIn` flag for a host library's own catalogue. `@dawcore/components` sets it on its `native-*` effects, so the React effect picker lists only what the app registered.
