import React, { useId, useState } from 'react';
import styled from 'styled-components';
import {
  clipControlsText,
  formatAnnotationTime,
  ignoreHeldEnter,
  isComposingKey,
  isElementShown,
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
  /* On the text: a field has the space of its message below it. */
  align-items: baseline;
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

/**
 * Beside the fields while a few buttons fit there: a second line of them is then
 * next to the space of the fields' messages, not below it.
 */
const Buttons = styled.div`
  display: flex;
  flex: 1 1 24rem;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.5rem;
`;

const Field = styled.span`
  display: inline-flex;
  align-items: baseline;
  gap: 0.25rem;
`;

const InputAndMessage = styled.span`
  display: inline-flex;
  flex-direction: column;
`;

const TimeText = styled(BaseInput)`
  width: 8em;
`;

/**
 * The space of the message, always as high as its text needs, as wide as the
 * input: the focus leaves the field when a button is pressed, and a button that
 * moved away then would miss its click. Generated content, not a hidden copy,
 * which a search for the text would find.
 */
const MessageSpace = styled.span`
  display: grid;
  width: 0;
  min-width: 100%;
  font-size: ${(props) => props.theme.fontSizeSmall};
  overflow-wrap: anywhere;

  &::before {
    content: attr(data-message);
    visibility: hidden;
  }

  &::before,
  & > * {
    grid-area: 1 / 1;
  }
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
  /** The time of the field when the text was refused as no time; `null` while it is typed. */
  readonly refusedAt: number | null;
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
  const [draft, setDraft] = useState<Draft | null>(null);
  // Refused text was meant for the time it was typed over; text that is being
  // typed outlasts a change of it.
  const isOver =
    draft !== null &&
    (readOnly ||
      draft.clipId !== clipId ||
      (draft.refusedAt !== null && draft.refusedAt !== seconds));
  // Dropped, not only hidden: the clip or the time can come back. React starts
  // this render again at once.
  if (isOver) setDraft(null);
  const isRefused = draft !== null && draft.refusedAt !== null;
  const shown = seconds === null ? '' : formatAnnotationTime(seconds);

  const handOver = () => {
    if (!draft || seconds === null) return;
    const time = readTypedTime(draft.text, seconds);
    if (time.kind === 'unreadable') {
      setDraft({ ...draft, refusedAt: seconds });
      return;
    }
    setDraft(null);
    if (time.kind === 'time') onTime(draft.clipId, time.seconds);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (isComposingKey(event.nativeEvent)) return;
    if (event.key === 'Enter') {
      // The focus stays, and a form around the editor is not sent, also when
      // the field is read-only.
      event.preventDefault();
      handOver();
    } else if (event.key === 'Escape' && draft) {
      event.preventDefault();
      setDraft(null);
    }
  };

  return (
    <Field>
      <label htmlFor={id}>{label}</label>
      <InputAndMessage>
        <TimeText
          id={id}
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={draft?.text ?? shown}
          readOnly={readOnly}
          aria-invalid={isRefused || undefined}
          aria-describedby={isRefused ? `${id}-problem` : undefined}
          onChange={(event) => {
            const text = event.target.value;
            if (clipId === null) return;
            setDraft(text === shown ? null : { clipId, text, refusedAt: null });
          }}
          onBlur={(event) => {
            // A panel that is hidden with text in it: not every browser says so,
            // and nobody left the field.
            if (isElementShown(event.target)) handOver();
            else setDraft(null);
          }}
          onKeyDown={handleKeyDown}
        />
        {/* A new alert each time: in Chrome, VoiceOver does not say a text its
            region had before, and its cursor stops at an empty one. */}
        <MessageSpace data-message={notATime}>
          {isRefused && (
            <span id={`${id}-problem`} role="alert">
              {notATime}
            </span>
          )}
        </MessageSpace>
      </InputAndMessage>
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
      <Buttons>
        {STEPS.map((action) => button(action, isEditable, (selected) => onStep(selected, action)))}
        {button('removeClip', clip !== null, onRemove)}
      </Buttons>
    </Panel>
  );
};
