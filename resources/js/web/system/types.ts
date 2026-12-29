/**
 * The props every `/system` screen's container receives from
 * `RendersSystemScreen::systemScreen()`, beyond whatever data that screen adds
 * of its own.
 */

import type { Flash } from './useFlash';

export interface SystemScreenProps {
  title: string;
  url: string;
  flash: Flash | null;
}
