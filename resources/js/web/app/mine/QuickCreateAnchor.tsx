/**
 * Where the quick-create popover sits — Tier B, because a scroller clips
 * anything z-index cannot beat. Rendered INTO the pressed day's canvas: it
 * keeps the dashed ghost there as the slot marker and drops a zero-size anchor
 * at the slot's right edge, from which `HoistedPanel` (a fixed portal to
 * `<body>`, clamped to the window and following scroll) draws the card.
 * See `docs/handbook/frontend/popovers.md`, rule 4.
 *
 * ⚠️ THE SLOT IS HANDED TO `HoistedPanel`: the card flips to the slot's left (or
 * under/over it) rather than covering it, keeps clear of the phone's bottom bar,
 * and when the slot scrolls out of view it hides — or closes, holding nothing.
 * The card's height is capped at the window's room; past it, its body scrolls.
 */

import React, { useLayoutEffect, useRef, useState } from 'react';

import { blockTop } from '../../../ui/app/mine/agendaCalc';
import { MineAgendaComposerGhost } from '../../../ui/app/mine/MineAgendaComposer';
import { QuickCreatePopover, type QuickCreatePopoverProps, type QuickCreateVocabulary } from '../../../ui/app/mine/QuickCreatePopover';
import { HoistedPanel, hoistedFloor } from '../task/HoistedPanel';
import { submitChord } from '../../chrome/submitChord';
import type { WebQuickCreateFields } from './useQuickCreateFields';

/**
 * The popover's `fields` with the real `<input type="file">` swapped in — DOM, so it is drawn here and
 * the card only asks for it. CLIPPED, never `hidden` (`QuickAddHost`'s own note: a hidden input cannot
 * always be opened by `.click()`), and emptied after each pick so the same file can be chosen twice.
 */
function usePickerFields(fields: WebQuickCreateFields | undefined): QuickCreatePopoverProps['fields'] {
  const input = useRef<HTMLInputElement | null>(null);

  if (fields === undefined) return undefined;

  const { onAddFiles, ...rest } = fields;

  // The desktop hands the plain prop: it cannot take a file, so it gets no picker.
  if (typeof onAddFiles !== 'function') return rest;

  return {
    ...rest,
    onOpenFilePicker: () => input.current?.click(),
    filePicker: (
      <input
        ref={input}
        type="file"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        data-testid="quick-create-file"
        onChange={(event) => {
          const chosen = event.currentTarget.files;

          if (chosen !== null && chosen.length > 0) onAddFiles(Array.prototype.slice.call(chosen) as File[]);

          event.currentTarget.value = '';
        }}
        style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
      />
    ),
  };
}

export interface QuickCreateAnchorProps extends Omit<QuickCreatePopoverProps, 'dayLabel' | 'start' | 'minutes' | 'fields'> {
  /** Web: `useQuickCreateFields()`'s answer, which can take files. Desktop hands the plain prop. */
  fields?: WebQuickCreateFields | QuickCreatePopoverProps['fields'];
  start: number;
  minutes: number;
  /** `Y-m-d` — the column the popover stands on. */
  day: string;
  windowStart: number;
  hourHeightPx: number;
  /** Plan §11: the grid's row tops when a mid-day stretch is folded. */
  rows?: readonly number[];
}

/** Every sentence the popover speaks, from the host's own `js`-group translator. `overrides` keeps a host's own wording (desktop's words bundle). */
export function quickCreateVocabulary(t: (key: string) => string, overrides: Partial<QuickCreateVocabulary> = {}): QuickCreateVocabulary {
  return {
    newTask: t('new_task'),
    timeBlock: t('time_block'),
    timeBlockNew: t('time_block_new'),
    composeMode: t('compose_mode'),
    durationUnitHour: t('duration_unit_hour'),
    durationUnitMinute: t('duration_unit_minute'),
    duration: t('quick_duration'),
    durationCustom: t('quick_duration_custom'),
    descriptionPlaceholder: t('quick_description_placeholder'),
    addTask: t('add_task'),
    addBlock: t('add_block'),
    cancel: t('quick_cancel'),
    hint: t('quick_hint').replace(':keys', submitChord()),
    taskAdded: t('quick_task_added'),
    blockAdded: t('quick_block_added'),
    addedCount: t('quick_added_count'),
    blockIgnores: t('quick_block_ignores'),
    priority: t('priority'),
    priorityNone: t('quick_priority_none'),
    priorityUrgent: t('priority_urgent'),
    priorityHigh: t('priority_high'),
    priorityMedium: t('priority_medium'),
    priorityLow: t('priority_low'),
    space: t('space'),
    ...overrides,
  };
}

/** The window's height less its margins and the bottom bar — the tallest the card may be. */
function useRoom(): number | undefined {
  const [room, setRoom] = useState<number | undefined>(undefined);

  useLayoutEffect(() => {
    const measure = (): void => setRoom(Math.max(160, hoistedFloor() - 16));

    measure();
    window.addEventListener('resize', measure);

    return () => window.removeEventListener('resize', measure);
  }, []);

  return room;
}

/** Anything typed or chosen: a card holding it is hidden while its slot is away, never dropped. */
function holdsSomething(props: { title: string; description: string; priority: string | null; fields?: QuickCreateAnchorProps['fields'] }): boolean {
  const fields = props.fields;

  return (
    props.title.trim() !== '' ||
    props.description.trim() !== '' ||
    props.priority !== null ||
    (fields !== undefined && (fields.sectionId !== null || fields.labelIds.length > 0 || fields.assigneeId !== null || fields.repeat !== null || fields.files.length > 0))
  );
}

/** `Mon 29 Sep`, in the page's own language. */
export function quickCreateDayLabel(day: string): string {
  const date = new Date(`${day}T12:00:00`);

  if (Number.isNaN(date.getTime())) return day;

  const lang = typeof document === 'undefined' ? '' : document.documentElement.lang;

  return date.toLocaleDateString(lang || undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

export function QuickCreateAnchor(props: QuickCreateAnchorProps): React.ReactElement {
  const { day, windowStart, hourHeightPx, rows, fields, ...popover } = props;
  const withPicker = usePickerFields(fields as WebQuickCreateFields | undefined);
  const ghost = useRef<HTMLDivElement | null>(null);
  const room = useRoom();

  return (
    <>
      {/* A bare `div` is `position: static`, so the ghost still resolves against the canvas. */}
      <div ref={ghost} style={{ pointerEvents: 'none' }}>
        <MineAgendaComposerGhost
          start={props.start}
          minutes={props.minutes}
          windowStart={windowStart}
          hourHeightPx={hourHeightPx}
          rows={rows}
          icon={props.icon}
          timeFormat={props.timeFormat}
        />
      </div>
      <div style={{ position: 'absolute', left: 'calc(100% + 8px)', top: blockTop(props.start, windowStart, hourHeightPx, rows), width: 0, height: 0 }}>
        <HoistedPanel slot={() => ghost.current?.firstElementChild} onAway={(away) => away && !holdsSomething(props) && props.onClose()}>
          <QuickCreatePopover {...popover} fields={withPicker} dayLabel={quickCreateDayLabel(day)} maxHeight={room} />
        </HoistedPanel>
      </div>
    </>
  );
}

/**
 * The same popover in a month/week cell or the agenda's all-day band: no start
 * clock, so the row reads the date alone and the create is dated but untimed.
 * Task only — those grids have never made a block. The zero-height relative box
 * gives the absolute anchor the cell's own width, so the card opens BESIDE the
 * cell and `HoistedPanel` clamps it inside the window.
 */
export type QuickCreateDayAnchorProps = Omit<QuickCreatePopoverProps, 'dayLabel' | 'start' | 'minutes' | 'mode' | 'showModeToggle' | 'onChangeMode' | 'onChangeMinutes' | 'fields'> & { day: string; fields?: QuickCreateAnchorProps['fields'] };

export function QuickCreateDayAnchor(props: QuickCreateDayAnchorProps): React.ReactElement {
  const { day, fields, ...popover } = props;
  const withPicker = usePickerFields(fields as WebQuickCreateFields | undefined);
  const cell = useRef<HTMLDivElement | null>(null);
  const room = useRoom();

  return (
    <div ref={cell} style={{ position: 'relative', height: 0 }}>
      <div style={{ position: 'absolute', left: 'calc(100% + 8px)', top: 0, width: 0, height: 0 }}>
        <HoistedPanel slot={() => cell.current} onAway={(away) => away && !holdsSomething(props) && props.onClose()}>
          <QuickCreatePopover {...popover} fields={withPicker} mode="task" showModeToggle={false} onChangeMode={() => undefined} dayLabel={quickCreateDayLabel(day)} maxHeight={room} />
        </HoistedPanel>
      </div>
    </div>
  );
}
