/**
 * The date cell's Tier B half: the one DOM node the panel is measured against,
 * and the two presses that reach the network. `ui/app/schedule/DateCell.tsx`
 * draws the words; this is `schedule-cell.js`'s delegated click handler
 * (`:317-374`) and `date-field.js`'s ✕ (`:216-236`), said in React — both
 * files were deleted in round 6 (2026-09-18), so those line numbers are
 * history, not a place to go looking.
 *
 * ⚠️ IT EXISTS BECAUSE `onOpen` CARRIES NO COORDINATES, AND THAT IS THE RIGHT
 * SHAPE. Nothing portable can tell a Tier A component where it sits on a
 * viewport — `onLayout` measures against the parent and fires on resize, not
 * on a press — and the panel has to be placed at press time because the page
 * may have scrolled since. So the cell is wrapped in one span this file owns,
 * the real control inside it is measured, and `panelSpot()` off the seam
 * decides where the panel goes.
 *
 * ⚠️ THE ANCHOR IS THE LABEL BUTTON, NOT THE WRAPPER. The vanilla hangs the
 * panel off `[data-date-open]` — the words themselves — and hands the focus
 * back to it when the panel shuts. A `<span>` is not focusable, so anchoring on
 * the wrapper would place the panel a few pixels out AND drop a keyboard reader
 * on `<body>` after every OK. `role="button"` on `@piju/ui`'s `Pressable`
 * renders a REAL `<button>` (react-native-web's
 * `AccessibilityUtil.propsToAccessibilityComponent()`, the same mechanism that
 * makes `role="heading"` an `<hN>` — batch 8b measured it), so the first button
 * inside the cell IS the opener; the ✕ is the second, and is drawn only when
 * there is something to clear.
 *
 * ⚠️ THE WRAPPER IS `inline-flex`, WHICH IS WHAT THE PARTIAL'S OWN
 * `<span class="tasks-date">` ALREADY IS. It sits in `HomeTaskRow`'s `when`
 * cluster beside the late badge and the ⋯, so it must shrink like the inline
 * element it replaces rather than claim a row of its own.
 *
 * ⚠️ IT WEARS NO `data-date` AND NO `data-date-open`. `date-field.js` bound
 * `[data-date-open]` on the DOCUMENT with no class gate at all (`:239-251`) —
 * round 6 (2026-09-18) deleted the file, so those lines are history — and
 * while it stood, `web/drawer.ts` imported it on the first row press. A React
 * cell wearing the old spelling would have had `edit(box, true)` run over it
 * the moment the drawer's chunk had ever loaded, which was two controls
 * fighting over one date. `DateCell` wears `data-date-cell`; the
 * wrapper wears `data-date-host` and neither is a selector any vanilla module
 * knows.
 *
 * ⚠️ NO PROVIDER, NO PANEL, AND NO THROW. `useSchedulePicker()` answers `null`
 * outside a `SchedulePickerHost`, and a press then does nothing — the same
 * bargain the seam getters already keep for a chunk that is slow, blocked or
 * 404'd by a deploy mid-session.
 */

import React, { useRef } from 'react';

import { DateCell, type DateCellValue } from '@piju/ui/components/app/schedule/DateCell';
import { useSchedulePicker } from './SchedulePickerHost';

export interface DateCellHostProps {
  taskId: number;
  /** The row's own `due`, narrowed to the arm that is a CONTROL. */
  due: DateCellValue;
  /**
   * ⚠️ A SUB-TASK NEVER REPEATS. Home's rows pass `!row.classList.contains(
   * 'tasks-row--child')` in Blade; in React it is the row's own fact. The host
   * narrows it again against the fetched task's `parent`, so a caller that gets
   * this wrong cannot offer a rule the service would refuse.
   */
  canRepeat: boolean;
  labels: {
    /** `app.due` — the field's name AND the empty cell's invitation. */
    due: string;
    /** `app.clear_date` — the ✕'s name and its tooltip. */
    clearDate: string;
  };
  emptyGlyph: React.ReactNode;
  plusGlyph: React.ReactNode;
  clearGlyph: React.ReactNode;
  testID?: string;
}

export function DateCellHost(props: DateCellHostProps): React.ReactElement {
  const door = useSchedulePicker();
  const box = useRef<HTMLSpanElement | null>(null);

  /** The words themselves — see this file's own docblock on why not the wrapper. */
  function opener(): HTMLElement | null {
    const wrapper = box.current;

    if (wrapper === null) return null;

    return wrapper.querySelector('button') ?? wrapper;
  }

  return (
    <span
      ref={box}
      data-date-host=""
      style={{ display: 'inline-flex', minWidth: 0, maxWidth: '100%' }}
    >
      <DateCell
        due={props.due}
        labels={props.labels}
        emptyGlyph={props.emptyGlyph}
        plusGlyph={props.plusGlyph}
        clearGlyph={props.clearGlyph}
        onOpen={() => {
          const anchor = opener();

          if (door === null || anchor === null) return;

          door.open({ taskId: props.taskId, anchor, canRepeat: props.canRepeat });
        }}
        onClear={() => door?.clear({ taskId: props.taskId })}
        testID={props.testID}
      />
    </span>
  );
}
