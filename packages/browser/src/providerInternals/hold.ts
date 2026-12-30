/** What is in progress, counted: `active` while a `begin` has not been ended. */
export interface Hold {
  /** The returned `end` is idempotent. */
  begin(): () => void;
  readonly active: boolean;
}

/** Not React state: nothing renders when one begins or ends. */
export function createHold(): Hold {
  let count = 0;
  return {
    begin() {
      count++;
      let ended = false;
      return () => {
        if (ended) return;
        ended = true;
        count--;
      };
    },
    get active() {
      return count > 0;
    },
  };
}
