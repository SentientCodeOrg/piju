import type { ReactNode } from 'react';
import { unstable_createElement } from 'react-native-web';

function Contents({ children }: { children?: ReactNode }) { return children; }

/** RNW's exported factory provides its locale context when given dir.
 * Use a component with no DOM output to preserve shell selectors and drafts.
 * Importing its private provider can create a second context under SSR's CJS
 * resolution, so keep the factory and primitives on the same public import.
 */
export function DirectionProvider({ direction, children }: { direction: 'ltr' | 'rtl'; children: ReactNode }) {
  return unstable_createElement(Contents, { dir: direction, children });
}
