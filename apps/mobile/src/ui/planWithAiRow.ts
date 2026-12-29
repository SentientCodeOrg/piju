/**
 * "Plan with AI" as a `⋯` row — My tasks' and a board's, where the web's mast
 * offers it. Online-only, so offline it stays in the menu, dimmed, saying why
 * (`TaskActions`' `onlineRow` rule), rather than vanishing.
 */

import { taskDetailLabels, taskDetailT } from '@piju/ui/task-detail-labels';

import type { MenuItem } from './sheets/ContextMenu';

export function planWithAiRow(locale: string, offline: boolean, onPress: () => void): MenuItem {
  return {
    key: 'plan-with-ai',
    label: taskDetailT(locale)('ai_extract_title'),
    glyph: 'ai',
    detail: offline ? taskDetailLabels(locale).needsConnection : undefined,
    disabled: offline,
    onPress: offline ? () => {} : onPress,
  };
}
