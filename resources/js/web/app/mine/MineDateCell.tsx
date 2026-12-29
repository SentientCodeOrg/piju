/**
 * `/mine`'s due cell, drawn whole by the web — the words, the ✕, and the one
 * DOM node the product's own schedule panel is measured against.
 * `MineListRow.tsx` hands it everything through
 * `MineRowEditing.renderDatePanelCell`; `ui/app/schedule/DateCell.tsx` draws
 * the words, exactly as it does on Home.
 *
 * ⚠️ IT EXISTS BECAUSE THE REACT `/mine` HAD OPENED THE BROWSER'S OWN DATE
 * INPUT, AND THAT WAS NOT WHAT THE PAGE DID. `resources/js/pages/app-my-tasks-6.js:55-68`
 * loaded `web/schedule/picker.ts` and then `schedule-cell.js` on the Blade `/mine`;
 * `schedule-cell.js:297-380` bound a CAPTURE-phase document click on
 * `[data-date-open]`, called `preventDefault()` and `stopPropagation()`, and
 * opened the two-tab popover — Today/Tomorrow/Next week/Tonight, a month grid,
 * Time, Reminder, Repeat, Clear/OK. Because it was capture-phase it beat
 * `date-field.js:239-251`'s bubble handler, so `showPicker()` never ran on
 * that page and the native input was STORAGE. Both files, and the Blade
 * `/mine` they ran on, are gone since round 6, 2026-09-18 — this cell is what
 * carries the behaviour now. A React cell that opened the native input was
 * therefore not the Blade page with a different renderer; it
 * was the fallback the Blade page deliberately covered up.
 *
 * ⚠️ THE ANCHOR IS THE LABEL BUTTON, NOT THE WRAPPER — `DateCellHost.tsx`'s
 * own rule, and its reasoning holds verbatim here. The vanilla hangs the panel
 * off `[data-date-open]`, the words themselves, and hands the focus back to it
 * when the panel shuts. A `<span>` is not focusable, so anchoring on the
 * wrapper would place the panel a few pixels out AND drop a keyboard reader on
 * `<body>` after every OK. `role="button"` on `@piju/ui`'s `Pressable` renders
 * a REAL `<button>`, so the first button inside the cell IS the opener; the ✕
 * is the second, and is drawn only when there is something to clear.
 *
 * ⚠️ IT WEARS NO `data-date` AND NO `data-date-open`. `date-field.js` bound
 * `[data-date-open]` on the DOCUMENT with no class gate at all (`:239-251`),
 * and it WAS loaded on an Inertia `/mine` — `web/drawer.ts` imported it on
 * the first row press, until round 6 (2026-09-18) deleted the file and
 * dropped the import (`drawer.ts`'s own docblock). A React cell wearing the
 * old spelling would have had `edit(box, true)` run over it the moment the
 * drawer's chunk had ever loaded, which was two controls fighting over one
 * date — the reason this cell still wears neither attribute.
 *
 * ⚠️ IT IS A SECOND CELL BESIDE `../schedule/DateCellHost.tsx`, NOT A REPLACEMENT
 * — and the pair will drift if nobody says so. That file is Home's: the same
 * wrapper, the same `opener()`, the same inline style. This one differs in
 * exactly three ways, each named above: the ✕ is the ROW's inline write rather
 * than the panel's endpoint, the row is told what the panel wrote through
 * `tasks:date-changed`, and the plus badge answers a pointer. Fix something
 * here and look there; the reverse holds too.
 *
 * ⚠️ NO PROVIDER, NO PANEL, AND NO THROW. `useSchedulePicker()` answers `null`
 * outside a `SchedulePickerHost`, and a press then does nothing — never a throw
 * in the middle of a row press.
 *
 * ⚠️ THE ✕ DOES NOT GO TO THE PANEL'S ENDPOINT, AND THAT WAS THE BLADE PAGE'S
 * OWN SPLIT. `date-field.js:216-236` (gone since round 6, 2026-09-18) emptied
 * the hidden input and dispatched `change`; on the Blade `/mine`,
 * `list-inline.js` was what saved it, so the ✕ earned that page's optimistic
 * value, its green/red row flash, its held-write marker and its re-sort —
 * `onClear` below replicates the same split. Only the panel's own Clear
 * button posts to `/items/{id}/schedule`. `onClear` is therefore the row's
 * own commit, handed down by `MineListRow.tsx` — routing it through
 * `door.clear()` would look identical and silently drop all four.
 *
 * ⚠️ AND THE ROW IS TOLD WHAT THE PANEL WROTE, BY THE EVENT RATHER THAN BY A
 * CALL. `schedule-cell.js:350-372` (gone since round 6, 2026-09-18) wrote the
 * day back into the cell, flashed the row and re-sorted it after a panel
 * save; the React row holds its own
 * optimistic `current.due` and re-seeds it from props NEVER
 * (`MineListRow.tsx`'s `useState(() => seedCurrent(task))`), so without this
 * the reader would pick a day, watch it save, and watch the cell keep the old
 * one. `SchedulePickerHost` announces `tasks:date-changed` on the document for
 * exactly this — *"whoever else on the page is holding a fact DERIVED from
 * this date"* — and this cell is one of them.
 */

import React, { useEffect, useRef, useState } from 'react';

import { DateCell, type DateCellValue } from '@piju/ui/components/app/schedule/DateCell';
import type { MineDatePanelCellOptions } from '../../../ui/app/mine/MineListRow';
import { useSchedulePicker } from '../schedule/SchedulePickerHost';

export interface MineDateCellProps extends MineDatePanelCellOptions {
  /** The row behind this cell — the panel fetches it rather than reading the row. */
  taskId: number;
  /**
   * ⚠️ A SUB-TASK NEVER REPEATS —
   * `schedule-cell.js:329`'s `!row.classList.contains('tasks-row--child')`,
   * which in React is the row's own fact. `SchedulePickerHost` narrows it
   * again against the fetched task's `parent`, so a caller that gets this
   * wrong cannot offer a rule the service would refuse.
   */
  canRepeat: boolean;
  /** `far fa-calendar` — `list-row.blade.php:721`'s own `emptyIcon`. */
  emptyGlyph: React.ReactNode;
  /**
   * `fas fa-plus` — the badge that says an empty cell can be filled in.
   *
   * ⚠️ PASSED, AND SHOWN ONLY WHILE A POINTER IS OVER THE CELL. Blade hides
   * `.tasks-date-plus` until the ROW is hovered (`app.css:6108-6117`). Neither
   * tier has a row-hover channel — so this cell answers the pointer itself,
   * over its own box rather than the whole row; the wrapper below carries the
   * reasoning. Omitting it draws no badge at all, which is where `/mine`
   * started and is strictly further from the Blade page than this.
   */
  plusGlyph?: React.ReactNode;
  /** `fas fa-xmark`. */
  clearGlyph: React.ReactNode;
}

export function MineDateCell(props: MineDateCellProps): React.ReactElement {
  const door = useSchedulePicker();
  const box = useRef<HTMLSpanElement | null>(null);
  /** Whether a pointer is over this cell — see the wrapper's own comment on the plus badge. */
  const [hovering, setHovering] = useState(false);

  /**
   * ⚠️ A REF, NOT A DEPENDENCY. The listener below is bound once per task id;
   * re-binding it on every render of a row that is being typed into would drop
   * an announcement arriving between the two.
   */
  const settle = useRef(props.onPanelSaved);

  useEffect(() => {
    settle.current = props.onPanelSaved;
  }, [props.onPanelSaved]);

  const taskId = props.taskId;

  useEffect(() => {
    function heard(event: Event): void {
      const detail = (event as CustomEvent).detail as { taskId?: unknown; dueDate?: unknown } | null;

      // ⚠️ `String()` ON BOTH SIDES — the vanilla reads its id off a `data-`
      // attribute and announces a STRING (`schedule-cell.js:361`), and
      // `SchedulePickerHost` kept that spelling deliberately.
      if (detail === null || detail === undefined || String(detail.taskId ?? '') !== String(taskId)) return;

      settle.current(typeof detail.dueDate === 'string' ? detail.dueDate : '');
    }

    document.addEventListener('tasks:date-changed', heard);

    return () => document.removeEventListener('tasks:date-changed', heard);
  }, [taskId]);

  /** The words themselves — see this file's own docblock on why not the wrapper. */
  function opener(): HTMLElement | null {
    const wrapper = box.current;

    if (wrapper === null) return null;

    return wrapper.querySelector('button') ?? wrapper;
  }

  const empty = props.value === '';

  const due: DateCellValue = {
    kind: 'edit',
    // ⚠️ `''` IS THE ROW'S SPELLING FOR "NO DAY" (`serverValue()`'s own
    // string-or-empty shape) AND `null` IS THE CELL'S. One conversion, here.
    value: empty ? null : props.value,
    // The raw day where the translator has not landed yet — `MineDueCell`'s
    // own `said !== '' ? said : props.value`, kept.
    said: props.said !== '' ? props.said : props.value,
    overdue: props.overdue,
  };

  return (
    <span
      ref={box}
      data-date-host=""
      // ⚠️ THE PLUS IS A HOVER BADGE IN BLADE, AND THIS IS ITS CHANNEL.
      // `app.css:6108-6117` hides `.tasks-date-plus` until the ROW is hovered,
      // and neither tier has a row-hover channel here: Tier A has no `:hover`
      // at all, and the row is a `View` that carries no class a stylesheet
      // could reach. Home draws the badge permanently and disclosed the trade;
      // `/mine` drew none and disclosed the other half. Both are wrong in the
      // same direction — the empty cell is the one `date-field.blade.php`
      // itself argues hardest for ("an empty cell that looks empty is a cell
      // nobody presses"). This wrapper is a real `<span>`, so it can answer a
      // pointer: the badge appears while the pointer is over THE CELL rather
      // than over the whole row. Narrower than Blade by a row's width, and it
      // fires at the moment a reader is already aiming at this cell.
      // ⚠️ POINTER EVENTS, NOT MOUSE — a finger fires neither, which is the
      // behaviour we want: on a touch screen there is no hover state to leave
      // behind, and Blade's badge is equally unreachable there.
      onPointerEnter={(event) => {
        if (event.pointerType === 'touch') return;

        setHovering(true);
      }}
      onPointerLeave={() => setHovering(false)}
      style={{ display: 'inline-flex', minWidth: 0, maxWidth: '100%' }}
    >
      <DateCell
        due={due}
        // ⚠️ ONE `due` LABEL, TWO STRINGS, AND THE CELL PICKS.
        // `date-field.blade.php:64-65` names an EMPTY cell by its invitation
        // and a FILLED one by the field; `DateCell` reads `labels.due` for the
        // accessible name and, for the title, the day itself where there is
        // one and this same string where there is not — which is exactly the
        // pair that partial draws.
        labels={{ due: empty ? props.addLabel : props.accessibilityLabel, clearDate: props.clearLabel }}
        emptyGlyph={props.emptyGlyph}
        plusGlyph={hovering ? props.plusGlyph ?? null : null}
        clearGlyph={props.clearGlyph}
        onOpen={() => {
          const anchor = opener();

          if (door === null || anchor === null) return;

          door.open({ taskId: props.taskId, anchor, canRepeat: props.canRepeat });
        }}
        onClear={props.onClear}
        testID={props.testID}
      />
    </span>
  );
}
