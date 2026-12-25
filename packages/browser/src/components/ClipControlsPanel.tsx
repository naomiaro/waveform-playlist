import React, { useId, useState } from 'react';
import styled from 'styled-components';
import {
  clipControlsText,
  formatAnnotationTime,
  ignoreHeldEnter,
  isComposingKey,
  readTypedTime,
} from '@waveform-playlist/core';
import type { ClipControlsText, ClipId, ClipStepAction } from '@waveform-playlist/core';
import type { ClipFacts } from '@waveform-playlist/engine';
import {
  BaseControlButton,
  BaseInput,
  ScreenReaderOnly,
  stopUnavailableClicks,
} from '@waveform-playlist/ui-components';

export interface ClipControlsPanelProps {
  /** The selected clip, or `null`: the panel stays, with nothing to do. */
  clip: ClipFacts | null;
  /** The app's words; a text left out is the English one. */
  text?: Partial<ClipControlsText>;
  onStep: (clipId: ClipId, action: ClipStepAction) => void;
  onStart: (clipId: ClipId, seconds: number) => void;
  onLength: (clipId: ClipId, seconds: number) => void;
  onRemove: (clipId: ClipId) => void;
}

const Panel = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0;
  color: ${(props) => props.theme.textColor};
  font-family: ${(props) => props.theme.fontFamily};
  font-size: ${(props) => props.theme.fontSize};
`;

/** The whole name, on as many lines as it needs. */
const ClipName = styled.span`
  overflow-wrap: anywhere;
  font-weight: 600;
`;

const Field = styled.span`
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem;
`;

const TimeText = styled(BaseInput)`
  width: 8em;
`;

const STEPS: readonly ClipStepAction[] = [
  'moveEarlier',
  'moveLater',
  'trimStartEarlier',
  'trimStartLater',
  'trimEndEarlier',
  'trimEndLater',
];

interface TimeFieldProps {
  label: string;
  /** Said below the field for a text that is not a time. */
  notATime: string;
  clipId: ClipId | null;
  /** `null`: there is none to show, and none can be typed. */
  seconds: number | null;
  readOnly: boolean;
  onTime: (clipId: ClipId, seconds: number) => void;
}

/** What is being typed, and for which clip: another clip's field shows its own time. */
interface Draft {
  readonly clipId: ClipId;
  readonly text: string;
  readonly isUnreadable: boolean;
}

/** A time that is typed: Enter and leaving the field hand it over, Escape puts it back. */
const TimeField: React.FC<TimeFieldProps> = ({
  label,
  notATime,
  clipId,
  seconds,
  readOnly,
  onTime,
}) => {
  const id = useId();
  const [typed, setTyped] = useState<Draft | null>(null);
  const draft = typed?.clipId === clipId ? typed : null;
  const shown = seconds === null ? '' : formatAnnotationTime(seconds);

  const handOver = () => {
    if (!draft || seconds === null) return;
    const time = readTypedTime(draft.text, seconds);
    if (time.kind === 'unreadable') {
      setTyped({ ...draft, isUnreadable: true });
      return;
    }
    setTyped(null);
    if (time.kind === 'time') onTime(draft.clipId, time.seconds);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (isComposingKey(event.nativeEvent)) return;
    if (event.key === 'Enter') {
      // The focus stays, and a form around the editor is not sent.
      event.preventDefault();
      handOver();
    } else if (event.key === 'Escape' && draft) {
      event.preventDefault();
      setTyped(null);
    }
  };

  return (
    <Field>
      <label htmlFor={id}>{label}</label>
      <TimeText
        id={id}
        type="text"
        autoComplete="off"
        spellCheck={false}
        value={draft?.text ?? shown}
        readOnly={readOnly}
        aria-invalid={draft?.isUnreadable || undefined}
        aria-describedby={draft?.isUnreadable ? `${id}-problem` : undefined}
        onChange={(event) => {
          if (clipId !== null) setTyped({ clipId, text: event.target.value, isUnreadable: false });
        }}
        onBlur={handOver}
        onKeyDown={handleKeyDown}
      />
      <span id={`${id}-problem`} role="alert">
        {draft?.isUnreadable ? notATime : null}
      </span>
    </Field>
  );
};

/**
 * The panel that moves, trims and removes the selected clip without a drag
 * (#1113, WCAG 2.5.7): what it draws and what a press asks for. With no clip
 * selected its buttons are unavailable and its fields read-only, so none of
 * them loses the focus.
 */
export const ClipControlsPanel: React.FC<ClipControlsPanelProps> = ({
  clip,
  text,
  onStep,
  onStart,
  onLength,
  onRemove,
}) => {
  const id = useId();
  const words = clipControlsText(text);
  const clipId = clip?.clipId ?? null;
  const isEditable = clip?.editable ?? false;

  const button = (
    name: ClipStepAction | 'removeClip',
    isAvailable: boolean,
    press: (clipId: ClipId) => void
  ) => (
    <BaseControlButton
      key={name}
      type="button"
      ref={stopUnavailableClicks}
      onKeyDown={ignoreHeldEnter}
      aria-disabled={!isAvailable || undefined}
      onClick={() => {
        if (clipId !== null) press(clipId);
      }}
    >
      {words[name]}
    </BaseControlButton>
  );
  const field = (label: string, seconds: number | null, onTime: TimeFieldProps['onTime']) => (
    <TimeField
      label={label}
      notATime={words.notATime}
      clipId={clipId}
      seconds={seconds}
      readOnly={!isEditable}
      onTime={onTime}
    />
  );

  return (
    <Panel role="group" aria-labelledby={`${id}-label ${id}-name`}>
      <ScreenReaderOnly id={`${id}-label`}>{words.label}</ScreenReaderOnly>
      <ClipName id={`${id}-name`}>{clip?.name ?? words.noClip}</ClipName>
      {field(words.start, clip?.start ?? null, onStart)}
      {field(words.length, clip?.duration ?? null, onLength)}
      {STEPS.map((action) => button(action, isEditable, (selected) => onStep(selected, action)))}
      {button('removeClip', clip !== null, onRemove)}
    </Panel>
  );
};
