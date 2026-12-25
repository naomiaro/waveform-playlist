import { useRef } from 'react';

/**
 * Removing an effect removes the button that was pressed, and the focus would
 * drop to the page, where the next Space plays. `beforeRemove(instanceId)`
 * moves it to the Remove button that takes its place, else to the one before,
 * else to the select that adds an effect; `beforeClear()` moves it to the select.
 */
export function useRemovalFocus(instanceIds: readonly string[]) {
  const selectRef = useRef<HTMLSelectElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());

  return {
    selectRef,
    removeRef: (instanceId: string) => (button: HTMLButtonElement | null) => {
      if (button) buttons.current.set(instanceId, button);
      else buttons.current.delete(instanceId);
    },
    beforeRemove: (instanceId: string) => {
      const index = instanceIds.indexOf(instanceId);
      const neighbour = instanceIds[index + 1] ?? instanceIds[index - 1];
      const target = neighbour === undefined ? undefined : buttons.current.get(neighbour);
      (target ?? selectRef.current)?.focus();
    },
    beforeClear: () => selectRef.current?.focus(),
  };
}
