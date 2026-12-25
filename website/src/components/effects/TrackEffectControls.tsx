import React, { useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import styled from 'styled-components';
import { FORCED_COLORS_QUERY, MIN_TARGET_SIZE } from '@waveform-playlist/core';
import type { UseTrackDynamicEffectsReturn } from '@waveform-playlist/browser/tone';
import { effectCategories, useActiveEffects } from '@waveform-playlist/browser/tone';
import { AddEffectButton } from './AddEffectButton';
import { EffectSlider } from './EffectSlider';
import { ignoreHeldEnterOnButtons } from './ignoreHeldEnterOnButtons';
import { useRemovalFocus } from './useRemovalFocus';

// Compact button for track controls
const EffectsButton = styled.button<{ $hasEffects: boolean }>`
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: ${MIN_TARGET_SIZE}px;
  padding: 4px 8px;
  font-size: 10px;
  font-weight: 500;
  background: ${({ $hasEffects }) =>
    $hasEffects ? 'var(--ifm-color-primary, #3578e5)' : 'var(--ifm-background-surface-color, #f5f5f5)'};
  color: ${({ $hasEffects }) =>
    $hasEffects ? 'var(--wfpl-on-primary, #0a0a0f)' : 'var(--ifm-color-content-secondary, #525860)'};
  border: 1px solid ${({ $hasEffects }) =>
    $hasEffects ? 'var(--ifm-color-primary, #3578e5)' : 'var(--ifm-color-emphasis-300, #ddd)'};
  border-radius: 4px;
  cursor: pointer;
  /* Room for the focus ring (4px out of the button) beside the bar that marks
     the selected track at the start of its controls (4px, 6px in forced colours) */
  width: calc(100% - 20px);
  margin: 0 10px;
  justify-content: center;

  /* The browser's ring is under 3:1 against this fill and the light column:
     a ring in the page's text colour, off the button */
  &:focus-visible {
    outline: 2px solid var(--ifm-color-content, #1c1e21);
    outline-offset: 2px;
  }

  &:hover {
    background: ${({ $hasEffects }) =>
      $hasEffects ? 'var(--ifm-color-primary-dark, #2d66c3)' : 'var(--ifm-color-emphasis-200, #e0e0e0)'};
  }
`;

const EffectsBadge = styled.span`
  font-size: 9px;
  padding: 1px 5px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.3);
  font-weight: 600;

  [data-theme='dark'] & {
    background: rgba(0, 0, 0, 0.3);
  }
`;

// A native modal dialog: the browser gives the role, holds the focus inside,
// closes on Escape and returns the focus to the FX button. The page behind does
// not scroll while it is open (custom.css, `dialog:modal`).
const Modal = styled.dialog`
  padding: 0;
  border: none;
  background: #ffffff;
  color: inherit;
  border-radius: 8px;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
  max-width: 500px;
  width: 90%;
  max-height: 80vh;
  overflow: hidden;

  &[open] {
    display: flex;
    flex-direction: column;
  }

  &::backdrop {
    background: rgba(0, 0, 0, 0.5);
  }

  /* The shadow and the backdrop's colour are gone there */
  @media ${FORCED_COLORS_QUERY} {
    outline: 2px solid CanvasText;
  }

  [data-theme='dark'] & {
    background: #1a1a1f;
  }
`;

const showAsModal = (dialog: HTMLDialogElement | null) => {
  if (!dialog || dialog.open) return;
  // Measured while the scrollbar is still there: custom.css keeps its room
  const page = document.documentElement;
  page.style.setProperty('--wfpl-scrollbar-width', `${window.innerWidth - page.clientWidth}px`);
  dialog.showModal();
};

const ModalHeader = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px;
  border-bottom: 1px solid var(--ifm-color-emphasis-200, #e0e0e0);
  background: #f5f5f5;

  [data-theme='dark'] & {
    background: #252530;
  }
`;

const ModalTitle = styled.h2.attrs({ className: 'heading-as-h3' })`
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--ifm-color-content, #333);
`;

const CloseButton = styled.button`
  background: none;
  border: none;
  font-size: 24px;
  cursor: pointer;
  color: var(--ifm-color-content-secondary, #666);
  line-height: 1;
  padding: 0;

  &:hover {
    color: var(--ifm-color-content, #333);
  }
`;

const ModalBody = styled.div`
  padding: 16px;
  overflow-y: auto;
  flex: 1;
  background: #ffffff;

  [data-theme='dark'] & {
    background: #1a1a1f;
  }
`;

const AddEffectRow = styled.div`
  display: flex;
  gap: 8px;
  margin-bottom: 16px;
`;

const EffectSelect = styled.select`
  flex: 1;
  padding: 8px 12px;
  font-size: 14px;
  border: 1px solid var(--ifm-color-emphasis-300, #ddd);
  border-radius: 4px;
  background: #ffffff;
  color: var(--ifm-color-content, #333);
  cursor: pointer;

  &:focus {
    border-color: var(--ifm-color-primary, #3578e5);
  }

  [data-theme='dark'] & {
    background: #252530;
    color: #e0e0e0;
    border-color: #404050;
  }
`;

const EffectsList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

const EffectCard = styled.div`
  border: 1px solid var(--ifm-color-emphasis-200, #e0e0e0);
  border-radius: 6px;
  overflow: hidden;
`;

const EffectCardHeader = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 12px;
  background: #f5f5f5;
  border-bottom: 1px solid var(--ifm-color-emphasis-200, #e0e0e0);

  [data-theme='dark'] & {
    background: #252530;
  }
`;

const EffectName = styled.span<{ $bypassed: boolean }>`
  font-weight: 500;
  font-size: 14px;
  color: ${({ $bypassed }) =>
    $bypassed ? 'var(--ifm-font-color-secondary, #525860)' : 'var(--ifm-color-content, #333)'};
`;

const BypassButton = styled.button<{ $bypassed: boolean }>`
  padding: 4px 8px;
  font-size: 14px;
  background: ${({ $bypassed }) =>
    $bypassed ? 'var(--ifm-color-emphasis-300, #ddd)' : 'var(--ifm-color-success-darkest, #007300)'};
  color: ${({ $bypassed }) =>
    $bypassed ? 'var(--ifm-color-content-secondary, #666)' : 'white'};
  border: none;
  border-radius: 4px;
  cursor: pointer;
  line-height: 1;
  transition: all 0.15s ease;

  &:hover {
    background: ${({ $bypassed }) =>
      $bypassed ? 'var(--ifm-color-emphasis-400, #ccc)' : 'color-mix(in srgb, var(--ifm-color-success-darkest, #007300) 85%, black)'};
  }
`;

const RemoveButton = styled.button`
  padding: 4px 8px;
  font-size: 12px;
  background: var(--wfpl-danger-fill, #af272b);
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;

  &:hover {
    background: color-mix(in srgb, var(--wfpl-danger-fill, #af272b) 85%, black);
  }
`;

const HeaderButtons = styled.div`
  display: flex;
  gap: 6px;
  align-items: center;
`;

const ParametersGrid = styled.div`
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #ffffff;

  [data-theme='dark'] & {
    background: #1a1a1f;
  }
`;

const ParameterRow = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
`;

const ParamLabel = styled.span`
  width: 100px;
  font-size: 13px;
  color: var(--ifm-color-content-secondary, #666);
  flex-shrink: 0;
`;

const ParamSlider = styled(EffectSlider)`
  flex: 1;
`;

const ParamValue = styled.span`
  width: 60px;
  text-align: right;
  font-family: monospace;
  font-size: 12px;
  color: var(--ifm-color-content, #333);
`;

const EmptyState = styled.div`
  text-align: center;
  padding: 24px;
  color: var(--ifm-color-content-secondary, #666);
  font-size: 14px;
`;

interface TrackEffectControlsProps {
  trackId: string;
  trackName?: string;
  effectsManager: UseTrackDynamicEffectsReturn;
}

export const TrackEffectControls: React.FC<TrackEffectControlsProps> = ({
  trackId,
  trackName,
  effectsManager,
}) => {
  const {
    getTrackEffects,
    availableEffects,
    addEffectToTrack,
    removeEffectFromTrack,
    updateTrackEffectParameter,
    toggleBypass,
  } = effectsManager;

  const [isOpen, setIsOpen] = useState(false);
  const titleId = useId();
  const pressedBackdrop = useRef(false);
  const [selectedEffect, setSelectedEffect] = useState<string>('');

  const activeEffects = useActiveEffects(getTrackEffects(trackId));
  const { selectRef, removeRef, beforeRemove } = useRemovalFocus(
    activeEffects.map((effect) => effect.instanceId)
  );

  const handleAdd = () => {
    if (selectedEffect) {
      addEffectToTrack(trackId, selectedEffect).catch((err: unknown) =>
        console.error('Could not add effect: ' + String(err))
      );
      setSelectedEffect('');
    }
  };

  const formatValue = (value: number, unit?: string) => {
    const formatted = value < 10 ? value.toFixed(2) : value < 100 ? value.toFixed(1) : Math.round(value);
    return unit ? `${formatted}${unit}` : String(formatted);
  };

  return (
    <>
      <EffectsButton
        $hasEffects={activeEffects.length > 0}
        onClick={() => setIsOpen(true)}
        // Closing the dialog with Enter brings the focus back here
        onKeyDown={ignoreHeldEnterOnButtons}
        title="Configure track effects"
      >
        FX
        {activeEffects.length > 0 && (
          <EffectsBadge>{activeEffects.length}</EffectsBadge>
        )}
      </EffectsButton>

      {isOpen && createPortal(
        <Modal
          ref={showAsModal}
          aria-labelledby={titleId}
          onClose={() => setIsOpen(false)}
          onKeyDown={ignoreHeldEnterOnButtons}
          // A press and a release on the backdrop close it; a drag that starts or
          // ends inside does not, though its click is the dialog's too
          onPointerDown={(e) => {
            pressedBackdrop.current = e.target === e.currentTarget;
          }}
          onPointerUp={(e) => {
            if (e.target !== e.currentTarget) pressedBackdrop.current = false;
          }}
          onClick={(e) => {
            if (pressedBackdrop.current && e.target === e.currentTarget) e.currentTarget.close();
          }}
        >
          <ModalHeader>
            <ModalTitle id={titleId}>
              {trackName ? `${trackName} Effects` : 'Track Effects'}
            </ModalTitle>
            <CloseButton aria-label="Close" onClick={(e) => e.currentTarget.closest('dialog')?.close()}>&times;</CloseButton>
          </ModalHeader>

          <ModalBody>
            <AddEffectRow>
              <EffectSelect
                ref={selectRef}
                aria-label="Effect to add"
                value={selectedEffect}
                onChange={(e) => setSelectedEffect(e.target.value)}
              >
                <option value="">Select effect to add...</option>
                {effectCategories.map((cat) => (
                  <optgroup key={cat.id} label={cat.name}>
                    {availableEffects
                      .filter((e) => e.category === cat.id)
                      .map((effect) => (
                        <option key={effect.id} value={effect.id}>
                          {effect.name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </EffectSelect>
              <AddEffectButton unavailable={!selectedEffect} onAdd={handleAdd}>
                Add
              </AddEffectButton>
            </AddEffectRow>

            {activeEffects.length === 0 ? (
              <EmptyState>
                No effects added yet. Select an effect above to get started.
              </EmptyState>
            ) : (
              <EffectsList>
                {activeEffects.map((effect) => (
                  <EffectCard key={effect.instanceId}>
                    <EffectCardHeader>
                      <EffectName $bypassed={effect.bypassed}>
                        {effect.definition.name}
                        {effect.bypassed && ' (bypassed)'}
                      </EffectName>
                      <HeaderButtons>
                        <BypassButton
                          $bypassed={effect.bypassed}
                          onClick={() => toggleBypass(trackId, effect.instanceId)}
                          aria-label={(effect.bypassed ? 'Enable ' : 'Bypass ') + effect.definition.name}
                          title={effect.bypassed ? 'Enable effect' : 'Bypass effect'}
                        >
                          {'\u23FB'}
                        </BypassButton>
                        <RemoveButton
                          ref={removeRef(effect.instanceId)}
                          onClick={() => {
                            beforeRemove(effect.instanceId);
                            removeEffectFromTrack(trackId, effect.instanceId);
                          }}
                        >
                          Remove
                        </RemoveButton>
                      </HeaderButtons>
                    </EffectCardHeader>
                    <ParametersGrid>
                      {effect.definition.parameters
                        .filter((p) => p.type === 'number')
                        .map((param) => (
                          <ParameterRow key={param.name}>
                            <ParamLabel>{param.label}</ParamLabel>
                            <ParamSlider
                              aria-label={effect.definition.name + ' ' + param.label}
                              min={param.min ?? 0}
                              max={param.max ?? 1}
                              step={param.step ?? 0.01}
                              value={effect.params[param.name] as number}
                              onChange={(e) =>
                                updateTrackEffectParameter(
                                  trackId,
                                  effect.instanceId,
                                  param.name,
                                  parseFloat(e.target.value)
                                )
                              }
                            />
                            <ParamValue>
                              {formatValue(
                                effect.params[param.name] as number,
                                param.unit
                              )}
                            </ParamValue>
                          </ParameterRow>
                        ))}
                    </ParametersGrid>
                  </EffectCard>
                ))}
              </EffectsList>
            )}
          </ModalBody>
        </Modal>,
        document.body
      )}
    </>
  );
};
