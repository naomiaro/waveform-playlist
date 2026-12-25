import React, { useState } from 'react';
import styled from 'styled-components';
import type { EffectDefinition } from '@waveform-playlist/browser/tone';
import { effectCategories } from '@waveform-playlist/browser/tone';
import { AddEffectButton } from './AddEffectButton';

const SelectorContainer = styled.div`
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
`;

const SelectWrapper = styled.div`
  position: relative;
  display: flex;
  gap: 4px;
`;

const Select = styled.select`
  padding: 8px 12px;
  border: 1px solid var(--ifm-color-emphasis-300, #ddd);
  border-radius: 6px;
  background: var(--ifm-background-color, white);
  color: var(--ifm-color-content, #333);
  font-size: 13px;
  cursor: pointer;
  min-width: 140px;

  &:focus {
    border-color: var(--ifm-color-primary, #3578e5);
  }

  option {
    background: var(--ifm-background-color, white);
    color: var(--ifm-color-content, #333);
  }
`;

const ClearButton = styled.button`
  padding: 8px 12px;
  background: transparent;
  color: var(--wfpl-danger-text, #af272b);
  border: 1px solid var(--wfpl-danger-text, #af272b);
  border-radius: 6px;
  font-size: 13px;
  cursor: pointer;
  transition: all 0.2s;

  &:hover {
    background: var(--wfpl-danger-fill, #af272b);
    color: white;
  }
`;

interface EffectSelectorProps {
  availableEffects: EffectDefinition[];
  onAddEffect: (effectId: string) => void;
  onClearAll: () => void;
  hasActiveEffects: boolean;
  /** The "Effect to add" select, where the focus goes when no effect is left. */
  selectRef: React.Ref<HTMLSelectElement>;
}

export const EffectSelector: React.FC<EffectSelectorProps> = ({
  availableEffects,
  onAddEffect,
  onClearAll,
  hasActiveEffects,
  selectRef,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedEffect, setSelectedEffect] = useState<string>('');

  // Filter effects by category
  const filteredEffects =
    selectedCategory === 'all'
      ? availableEffects
      : availableEffects.filter((e) => e.category === selectedCategory);

  const handleAdd = () => {
    if (selectedEffect) {
      onAddEffect(selectedEffect);
      setSelectedEffect('');
    }
  };

  return (
    <SelectorContainer>
      <SelectWrapper>
        <Select
          aria-label="Effect category"
          value={selectedCategory}
          onChange={(e) => {
            setSelectedCategory(e.target.value);
            setSelectedEffect('');
          }}
        >
          <option value="all">All Categories</option>
          {effectCategories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </Select>
      </SelectWrapper>

      <SelectWrapper>
        <Select
          ref={selectRef}
          aria-label="Effect to add"
          value={selectedEffect}
          onChange={(e) => setSelectedEffect(e.target.value)}
        >
          <option value="">Select Effect...</option>
          {filteredEffects.map((effect) => (
            <option key={effect.id} value={effect.id}>
              {effect.name}
            </option>
          ))}
        </Select>
      </SelectWrapper>

      <AddEffectButton unavailable={!selectedEffect} onAdd={handleAdd}>
        Add Effect
      </AddEffectButton>

      {hasActiveEffects && (
        <ClearButton onClick={onClearAll}>Clear All</ClearButton>
      )}
    </SelectorContainer>
  );
};
