import { createContext } from 'react';

/**
 * Internal (not exported from the package): the clip's box is an option with a
 * spoken name (`Clip`'s `option`), so the name in its header is not read a
 * second time.
 */
export const ClipIsOptionContext = createContext(false);
