/**
 * A task row's long press on iOS: the row's own menu (`useTaskActionGroups`,
 * the same rows `TaskActions` draws) as the native context menu, `HoldMenu`,
 * and — given `drag` — the drag it turns into. Its pickers are `render()`'s.
 *
 * ⚠️ RENDER IT ONLY WHERE {@link NATIVE_HOLD}: elsewhere the screen keeps the
 * row's JS `onLongPress` → `TaskActions`, and Android its PanResponder drag.
 */
import React from 'react';

import { DragMenuRow } from '../../modules/drag-menu';
import { HoldMenu } from './MoreMenu';
import { useTaskActionGroups } from './TaskActions';

/** iOS, on a build with the `drag-menu` module. */
export const NATIVE_HOLD = DragMenuRow !== null;

const noop = (): void => {};

export function TaskHold({ off, drag, style, children, ...actions }: Omit<Parameters<typeof useTaskActionGroups>[0], 'externalMenu' | 'onClose'> & {
  /** No menu — a list in select mode, as `TaskRow`'s own long press there. */
  off?: boolean;
  drag?: React.ComponentProps<typeof HoldMenu>['drag'];
  style?: React.ComponentProps<typeof HoldMenu>['style'];
  children: React.ReactElement;
}): React.ReactElement {
  const menu = useTaskActionGroups({ ...actions, externalMenu: true, onClose: noop });

  return (
    <>
      <HoldMenu groups={off ? [] : menu.groups} drag={drag} style={style}>{children}</HoldMenu>
      {menu.render()}
    </>
  );
}
