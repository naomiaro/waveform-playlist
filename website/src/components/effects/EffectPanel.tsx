import React from 'react';
import styled from 'styled-components';
import type { ActiveEffect, EffectParameter } from '@waveform-playlist/browser/tone';
import { EffectSlider } from './EffectSlider';

const PanelContainer = styled.div`
  background: var(--ifm-background-surface-color, #f5f5f5);
  border: 1px solid var(--ifm-color-emphasis-300, #ddd);
  border-radius: 8px;
  padding: 12px;
  margin-bottom: 8px;
`;

const PanelHeader = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--ifm-color-emphasis-200, #eee);
`;

const EffectName = styled.h3.attrs({ className: 'heading-plain' })<{ $bypassed: boolean }>`
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: ${({ $bypassed }) =>
    $bypassed ? 'var(--ifm-font-color-secondary, #525860)' : 'var(--ifm-color-content, #333)'};
`;

const CategoryBadge = styled.span`
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--ifm-color-primary-lighter, #e0e7ff);
  color: var(--wfpl-on-primary, #0a0a0f);
  text-transform: uppercase;
  font-weight: 500;

  [data-theme='dark'] & {
    background: var(--ifm-color-primary, #63C75F);
  }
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
  background: var(--wfpl-danger-fill, #af272b);
  color: white;
  border: none;
  border-radius: 4px;
  padding: 4px 8px;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.2s;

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
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 12px;
`;

const ParameterControl = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const ParameterLabel = styled.label`
  font-size: 11px;
  font-weight: 500;
  color: var(--ifm-color-content-secondary, #666);
  display: flex;
  justify-content: space-between;
  align-items: center;
`;

const ParameterValue = styled.span`
  font-size: 10px;
  color: var(--wfpl-primary-text, #c92a2a);
  font-weight: 600;
`;

interface EffectPanelProps {
  effect: ActiveEffect;
  onParameterChange: (instanceId: string, paramName: string, value: number) => void;
  onToggleBypass: (instanceId: string) => void;
  onRemove: (instanceId: string) => void;
  /** The Remove button, for the focus when another effect is removed. */
  removeRef: React.Ref<HTMLButtonElement>;
}

function formatValue(value: number, param: EffectParameter): string {
  const unit = param.unit || '';

  // Format based on step size
  if (param.step && param.step < 0.01) {
    return `${value.toFixed(3)}${unit}`;
  } else if (param.step && param.step < 0.1) {
    return `${value.toFixed(2)}${unit}`;
  } else if (param.step && param.step < 1) {
    return `${value.toFixed(1)}${unit}`;
  }
  return `${Math.round(value)}${unit}`;
}

export const EffectPanel: React.FC<EffectPanelProps> = ({
  effect,
  onParameterChange,
  onToggleBypass,
  onRemove,
  removeRef,
}) => {
  return (
    <PanelContainer>
      <PanelHeader>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <EffectName $bypassed={effect.bypassed}>
            {effect.definition.name}
            {effect.bypassed && ' (bypassed)'}
          </EffectName>
          <CategoryBadge>{effect.definition.category}</CategoryBadge>
        </div>
        <HeaderButtons>
          <BypassButton
            $bypassed={effect.bypassed}
            onClick={() => onToggleBypass(effect.instanceId)}
            aria-label={(effect.bypassed ? 'Enable ' : 'Bypass ') + effect.definition.name}
            title={effect.bypassed ? 'Enable effect' : 'Bypass effect'}
          >
            {'\u23FB'}
          </BypassButton>
          <RemoveButton ref={removeRef} onClick={() => onRemove(effect.instanceId)}>
            Remove
          </RemoveButton>
        </HeaderButtons>
      </PanelHeader>
      <ParametersGrid>
        {effect.definition.parameters.map((param) => {
          const value = effect.params[param.name] as number;
          return (
            <ParameterControl key={param.name}>
              <ParameterLabel>
                {param.label}
                <ParameterValue>{formatValue(value, param)}</ParameterValue>
              </ParameterLabel>
              <EffectSlider
                aria-label={effect.definition.name + ' ' + param.label}
                min={param.min}
                max={param.max}
                step={param.step}
                value={value}
                onChange={(e) =>
                  onParameterChange(effect.instanceId, param.name, parseFloat(e.target.value))
                }
              />
            </ParameterControl>
          );
        })}
      </ParametersGrid>
    </PanelContainer>
  );
};
