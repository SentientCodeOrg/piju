/**
 * The ⋯ / right-click menu on a My Tasks row — `resources/js/web/menu/row.ts`'s
 * `itemsFor()` in its order, words and icons, gated on the task's own
 * `canEdit` the way the web gates it (`row.ts:1117,1224,1227,1298`).
 *
 * ⚠️ FULLY CONTROLLED. Which row is open, which panel (menu or submenu) and
 * where it sits are the PARENT's one `RowMenuState` — lifted as far as
 * `DesktopWork.tsx`, because every sync tick unmounts this screen and a menu
 * holding its own stage came back half-open. `facts` (roles, people, delete
 * preview, pending) are loaded by `Mine.tsx` through `actions/rowMenuPort.ts`;
 * nothing here reads the database or the server.
 *
 * ⚠️ A FRAGMENT, NOT A BOX: the trigger is a flex child of the row and the
 * panel is absolutely placed against the ROW (`place` is row-relative). With
 * `bare` — how My Tasks draws it, the shared row owning its own ⋯ — there is
 * no trigger and `place` is viewport coordinates on a `position: fixed` panel.
 *
 * Exactly a `/mine` list row's menu: no Priority or quick dates (the row's own
 * inline cells set those — `stateOf()`'s `ranks`/`quickDates` screen gates),
 * no Assign (`itemsFor()` never offers it). New tab and new window (nothing
 * to open them in) are left out; Indent/Outdent only where the list answers
 * `nest` for the row, as `row.ts` offers them only where `state.nest` is.
 */

import { t } from '../../../../resources/js/web/t';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';
import { useTokens } from '@piju/ui/tokens';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import type { Card } from '@piju/core/view/cards';
import type { ActVerb, ParentOption } from '@piju/core/wire/online';
import type { DesktopCommand } from '../actions/commands';
import type { RowFacts, RowPort } from '../actions/rowMenuPort';
import { flash } from '../chrome/FlashHost';
import { offerCompleteOpenSubtasks } from './completeToast';
import { DESKTOP_BASE_URL } from '../session/session';
import { askPrompt } from '../../../../resources/js/web/chrome/promptStore';
import { isTyping } from '../chrome/shortcuts';
import { desktopLocale } from '../screens/workLabels';
import { DeleteConfirmHost, TaskDeleteHost, type WorkLabels } from './shared';
import { mayEdit, quickDates } from './mineRowRules';
import { dayLabel } from '@piju/core/when/format';
import { snoozeDays } from '@piju/core/view/flags';
import { publishedRegion } from '../region';
import { RANKS } from '@piju/ui/components/app/quickAdd/quickAddCalc';

export type RowMenuPanel = 'menu' | 'convert' | 'parent' | 'spaces' | 'priority' | 'snooze';
/** The confirms a row opens — `RowMenuDialogs`, over the whole screen. */
export type RowMenuDialog = 'milestone' | 'note' | 'space' | 'delete';
export interface RowMenuPlace { left?: number; right?: number; top?: number | string; bottom?: number | string; maxHeight?: number }
/** What a bare panel was opened against, in viewport coordinates — the ⋯'s box, or the pointer as a point. */
export interface RowMenuAnchor { left: number; right: number; top: number; bottom: number; pointer: boolean }
export interface RowMenuState { key: string; stage: RowMenuPanel | RowMenuDialog; place: RowMenuPlace; anchor?: RowMenuAnchor }
/** What an online verb made — `DesktopWork` opens it, now or once a pull has brought it. */
export interface MadeRef { kind: 'task' | 'note' | 'space'; tenantId: number; id: number }


export interface Item {
  key: string;
  label?: string;
  icon?: string;
  separator?: true;
  danger?: boolean;
  /** Drawn greyed, saying why — `row.ts` greys rather than drops a row that cannot act now. */
  disabled?: boolean;
  detail?: string;
  role?: 'menuitem' | 'menuitemradio' | 'menuitemcheckbox';
  checked?: boolean;
  /** Opens another panel rather than acting. */
  submenu?: boolean;
  /** A toggle row that leaves the panel open. */
  stays?: boolean;
  /** One strip of icon buttons, named by tooltip — `row.ts`'s `.tasks-menu-quick` deadline toolbar. */
  quick?: Item[];
  /** A row that holds the browser's own date field ("Pick a date…"): `onPick` hears the chosen day, `min` is the first allowed. */
  pick?: { min: string; onPick(day: string): void };
  onPress?(): void;
}

export interface MineRowMenuProps {
  card: Card;
  labels: WorkLabels;
  locale?: string;
  /** This row's state, or null while its menu is closed. */
  state: RowMenuState | null;
  /** Null until `Mine.tsx` has read them; the panel waits for them. */
  facts: RowFacts | null;
  online: boolean;
  loadParents(): Promise<ParentOption[]>;
  /** The ⋯ was pressed on a closed menu; the parent places the panel. */
  onOpen(): void;
  onStage(stage: RowMenuPanel | RowMenuDialog): void;
  /** `restore` puts focus back on the row — false when an outside press closed it. */
  onClose(restore: boolean): void;
  onOpenTask(): void;
  /** "Open in focus" — `web/menu/row.ts`'s `open-focus`: offered with the other ways of opening a task, never gated on edit rights. */
  onOpenFocus?(): void;
  /** "Rename" — the row's title starts renaming, as F2 does; absent where the row draws no renameable title. Touch has no double-click. */
  onRename?(): void;
  /** "Plan time…" — a block for this task in the next free slot of the agenda on screen. Absent: no clock to put one on. */
  onPlanTime?(): void;
  /**
   * What the screen offers beyond a list row — `data-menu-offers`' `dates`
   * (the quick-deadline rows) and `ranks` (Priority ▸), which a calendar and
   * an agenda declare because they draw no date or priority cell of their own.
   * `today` is the clock day the quick dates are about.
   */
  offers?: { dates: boolean; ranks: boolean; today: string };
  /** The reader's day, for Snooze's dates; absent, the device's own. */
  today?: string;
  onCommand(command: DesktopCommand): void | Promise<boolean>;
  /** The port's answer, when there is one — a follow-up that was made says so. */
  onOnline(verb: ActVerb, body: Record<string, unknown>): void | Promise<unknown>;
  /** {@link RowPort.openChildren} — the "still open" toast's read, off Done. Absent: no toast. */
  openChildren?(card: Card): Promise<number[]>;
  /** The follow-up toast's "Open it" — absent, the toast says the sentence alone. */
  onMade?(made: MadeRef): void;
  /**
   * The panel alone, `position: fixed` at `place` (viewport coordinates) —
   * My Tasks' shared row draws its own ⋯, so this draws no trigger.
   */
  bare?: boolean;
  /**
   * A bare panel's full content height, each time it draws a different list
   * (the menu, a submenu, the parents arriving) — the parent re-places it.
   */
  onMeasure?(height: number): void;
  /**
   * Indent/Outdent — the list's own `window.TasksListNest.offer()` for this
   * row (`web/app/mine/rowDrag.ts`): `why` greys Indent, `out` offers
   * Outdent. Absent off the list, where no tree has a sibling to nest under.
   */
  nest?: { why: string | null; out: boolean } | null;
  onNest?(direction: 'in' | 'out'): void;
  testID?: string;
}

export function MineRowMenu(props: MineRowMenuProps): React.ReactElement {
  const { card, labels, state, facts, online, onStage, onClose, onCommand, testID } = props;
  const words = taskDetailLabels(props.locale ?? desktopLocale());
  const tokens = useTokens();
  const [parents, setParents] = useState<ParentOption[] | null>(null);
  const [includeSubtasks, setIncludeSubtasks] = useState(true);
  const stage = state?.stage ?? null;
  const panel = stage !== null && facts !== null && ['menu', 'convert', 'parent', 'spaces', 'priority', 'snooze'].includes(stage) ? stage : null;

  // "Subtask" asks the server which tasks could hold this one.
  useEffect(() => {
    if (stage !== 'parent') { setParents(null); return undefined; }
    let live = true;
    props.loadParents().then((options) => {
      if (!live) return;
      if (options.length === 0) { flash(words.noParentOptions, 'warning'); onClose(true); } else setParents(options);
    }, () => { if (live) { flash(words.saveFailed, 'danger'); onClose(true); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per entry into the stage
  }, [stage]);

  const styles = StyleSheet.create({
    trigger: { alignItems: 'center', justifyContent: 'center', width: 28, height: 28, borderRadius: 8 },
    triggerOpen: { backgroundColor: tokens['surface-2'] },
    glyph: { fontSize: 14, lineHeight: 14, fontFamily: tokens['font-sans'], color: tokens.muted },
  });


  const editable = mayEdit(facts?.canEdit);
  /** Why an online row cannot act now, or null when it can — the phone's `cannot`. */
  const cannot = !online ? words.needsConnection : facts?.pending ? words.waitForSync : null;
  const act = (run: () => void) => () => { onClose(true); run(); };
  const onlineItem = (key: string, label: string, icon: string, run: () => void): Item => ({
    key, label, icon, disabled: cannot !== null, detail: cannot ?? undefined, onPress: run,
  });
  // `row.ts`'s `followUpSaid()`; a duplicate lands on screen and says nothing.
  const verb = (name: ActVerb, body: Record<string, unknown> = {}) => act(() => {
    // `madeSaid()`: the sentence, and the way in when the answer names a task.
    void Promise.resolve(props.onOnline(name, body)).then(made => {
      if (!made || name !== 'follow-up') return;
      const id = Number((made as { task_id?: unknown }).task_id);
      const onMade = props.onMade;
      flash(words.followUpCreated, 'success', Number.isInteger(id) && id > 0 && onMade
        ? { label: words.madeOpen, onPress: () => onMade({ kind: 'task', tenantId: card.tenantId, id }) } : undefined);
    });
  });
  const type = card.type || 'task';
  const today = props.today ?? props.offers?.today ?? deviceDay();

  const menuItems = (): Item[] => {
    const items: Item[] = [];
    // `itemsFor()`'s quick deadlines — first, and only where the screen asked for them.
    const offers = props.offers;
    if (editable && offers?.dates) {
      const dates = quickDates(offers.today);
      const quick: Item[] = [];
      for (const [key, label, icon] of [['today', 'due_today', 'fa-calendar-day'], ['tomorrow', 'due_tomorrow', 'fa-sun'], ['weekend', 'due_this_weekend', 'fa-couch'],
        ['monday', 'due_next_monday', 'fa-angles-right'], ['week', 'due_in_a_week', 'fa-calendar-plus'], ['none', 'due_remove', 'fa-calendar-xmark']] as const) {
        quick.push({ key: `date-${key}`, label: t(label), icon, danger: key === 'none', onPress: act(() => void onCommand({
          type: 'task.schedule', tenantId: card.tenantId, taskId: card.id, schedule: { due_date: key === 'none' ? null : dates[key] },
        })) });
      }
      items.push({ key: 'dates', label: t('due_date'), quick });
      items.push({ key: 'sep-dates', separator: true });
    }
    if (editable && props.onRename) items.push({ key: 'rename', label: t('rename'), icon: 'fa-pen', onPress: act(props.onRename) });
    if (editable) {
      items.push(onlineItem('duplicate', words.duplicateTask, 'fa-clone', verb('duplicate')));
      items.push(onlineItem('follow-up', words.createFollowUp, 'fa-diagram-next', verb('follow-up')));
    }
    // An approval is ANSWERED, in the drawer where the three outcomes are.
    if (type === 'approval') items.push({ key: 'approve', label: words.approve, icon: 'fa-stamp', onPress: act(props.onOpenTask) });
    else items.push({
      key: 'complete', label: card.done ? labels.mineRowMarkIncomplete : labels.mineRowMarkComplete,
      icon: card.done ? 'fa-rotate-left' : 'fa-circle-check',
      onPress: act(() => {
        const completing = !card.done;
        void Promise.resolve(onCommand({ type: completing ? 'task.complete' : 'task.reopen', tenantId: card.tenantId, taskId: card.id })).then(ok => {
          if (ok !== false && completing) offerCompleteOpenSubtasks(card, props.openChildren, onCommand, props.locale ?? desktopLocale());
        });
      }),
    });
    // The reader's own pin and hold (`mine_flags`): any reader who can see the task may flag it, so
    // none of this waits on `editable`. A finished task is neither pinned nor snoozed.
    const flags = facts?.flags;
    if (flags && !card.done) {
      const flag = (change: { pinned?: boolean | null; snoozed_until?: string | null; parked?: boolean | null }) =>
        act(() => void onCommand({ type: 'task.flags', tenantId: card.tenantId, taskId: card.id, flags: change }));
      items.push({ key: 'pin', label: flags.pinned ? t('unpin_task') : t('pin_task'), icon: 'fa-thumbtack', onPress: flag({ pinned: !flags.pinned }) });
      // Today's top priority, linked to this task (`day.priority`; the title is the sentence). Only a SYNCED task (a negative id is
      // not yet): the write queues under the default workspace, and a temp id named there could not be re-aimed. Never `priority`, the rank.
      // Said, as the web says it: on a list or a board nothing on screen changes, and the press would look dead.
      if (card.id > 0) items.push({ key: 'day-priority', label: t('home_priority_make'), icon: 'fa-flag', onPress: act(() => void Promise.resolve(onCommand({
        type: 'day.priority', tenantId: card.tenantId, day: today, title: card.title, task: { tenantId: card.tenantId, id: card.id },
      })).then(ok => { if (ok !== false) flash(t('saved'), 'success'); })) });
      const held = flags.parked || flags.snoozedUntil !== null;
      items.push(held
        ? { key: 'unsnooze', label: t('unsnooze'), icon: 'fa-bell', detail: flags.parked ? t('someday_chip') : t('snoozed_until', { date: dayLabel(flags.snoozedUntil!, today, props.locale) }),
          onPress: flag({ snoozed_until: null, parked: false }) }
        : { key: 'snooze', label: t('snooze'), icon: 'fa-moon', submenu: true, onPress: () => onStage('snooze') });
    }
    // `row.ts`'s `plan-time`: only where a clock is on screen to put the block on — the agenda.
    if (editable && props.onPlanTime) items.push({ key: 'plan-time', label: t('plan_time'), icon: 'fa-hourglass-half', onPress: act(props.onPlanTime) });
    if (editable && offers?.ranks) items.push({ key: 'priority', label: t('priority'), icon: 'fa-flag', submenu: true, onPress: () => onStage('priority') });
    if (editable) {
      items.push({ key: 'convert', label: labels.mineRowConvertTo, icon: 'fa-shapes', submenu: true, onPress: () => onStage('convert') });
      if ((facts?.targets.length ?? 0) > 0) items.push({ key: 'spaces', label: words.addToBoard, icon: 'fa-layer-group', submenu: true, onPress: () => onStage('spaces') });
      // `row.ts`: Indent greyed with its reason rather than dropped; Outdent only on a nested row.
      const nest = props.nest;
      if (nest) {
        // The reparent is the server's (`Mine.tsx`'s `reparent()`), so offline or pending greys them too.
        const why = nest.why === null ? cannot : t(nest.why);
        items.push({ key: 'indent', label: t('indent'), icon: 'fa-indent', disabled: why !== null, detail: why ?? undefined, onPress: act(() => props.onNest?.('in')) });
        if (nest.out) items.push({ key: 'outdent', label: t('outdent'), icon: 'fa-outdent', disabled: cannot !== null, detail: cannot ?? undefined, onPress: act(() => props.onNest?.('out')) });
      }
    }
    items.push({ key: 'sep-open', separator: true });
    items.push({ key: 'open', label: labels.mineRowOpenDetails, icon: 'fa-eye', onPress: act(props.onOpenTask) });
    // `row.ts`'s `open-focus`: with the other ways of opening it, not with the
    // writes — it changes nothing, so it is offered to a view-only reader too.
    if (props.onOpenFocus) items.push({ key: 'open-focus', label: t('open_in_focus'), icon: 'fa-circle-dot', onPress: act(props.onOpenFocus) });
    // `row.ts`'s `copyLink(linkTo(id))` — the web's address; a row not yet synced has none.
    // Written inside the key or the press, the gesture the clipboard asks for; a refusal puts the
    // link on screen, selected — `row.ts`'s `handOver()`, through the web's own prompt (`chrome/PromptSlot.tsx`).
    const link = `${DESKTOP_BASE_URL}/items/${card.id}/open`;
    items.push({ key: 'copy-link', label: t('copy_task_link'), icon: 'fa-link', disabled: card.id < 0, detail: card.id < 0 ? words.waitForSync : undefined,
      onPress: act(() => { void (navigator.clipboard?.writeText(link) ?? Promise.reject()).then(() => flash(t('link_copied'), 'success'), () => askPrompt({ title: t('copy_task_link'), body: t('copy_task_link_body'), label: t('prompt_link'), value: link, readonly: true, confirm: t('prompt_copy'), icon: 'fa-copy' })); }) });
    if (editable) {
      items.push({ key: 'sep-delete', separator: true });
      items.push({ key: 'delete', label: labels.deleteTask, icon: 'fa-trash', danger: true, onPress: () => onStage('delete') });
    }
    return items;
  };

  const radio = (key: string, label: string, checked: boolean, onPress: () => void): Item => ({ key, label, role: 'menuitemradio', checked, onPress });

  const panelItems = (): { label: string; items: Item[] } => {
    switch (panel) {
      // `priorityItems()`: the four ranks, the one it wears ticked — and pressing that one writes nothing.
      case 'priority': return {
        label: t('priority'),
        items: RANKS.map(rank => radio(rank.value, t(`priority_${rank.value}`), card.priority === rank.value,
          act(() => { if (card.priority !== rank.value) void onCommand({ type: 'task.update', tenantId: card.tenantId, taskId: card.id, edits: { priority: rank.value } }); }))),
      };
      case 'snooze': {
        // core's one rule: every day strictly after the reader's today, "next week" from their week start.
        const dates = snoozeDays(today, publishedRegion().first);
        const snooze = (change: { snoozed_until?: string | null; parked?: boolean | null }) =>
          act(() => void onCommand({ type: 'task.flags', tenantId: card.tenantId, taskId: card.id, flags: change }));
        return {
          label: t('snooze'),
          items: [
            { key: 'snooze-tomorrow', label: t('snooze_tomorrow'), icon: 'fa-sun', onPress: snooze({ snoozed_until: dates.tomorrow }) },
            { key: 'snooze-weekend', label: t('snooze_weekend'), icon: 'fa-couch', onPress: snooze({ snoozed_until: dates.weekend }) },
            { key: 'snooze-week', label: t('snooze_next_week'), icon: 'fa-angles-right', onPress: snooze({ snoozed_until: dates.nextWeek }) },
            { key: 'snooze-pick', label: t('snooze_pick'), icon: 'fa-calendar-day', pick: { min: dates.tomorrow, onPick: day => snooze({ snoozed_until: day })() } },
            { key: 'sep-someday', separator: true },
            { key: 'someday', label: t('someday_move'), icon: 'fa-cloud', onPress: snooze({ parked: true }) },
          ],
        };
      }
      case 'convert': return {
        label: labels.mineRowConvertTo,
        items: [
          ...(['task', 'milestone', 'approval'] as const).map((kind) => radio(kind,
            kind === 'task' ? labels.mineRowTypeTask : kind === 'milestone' ? labels.mineRowTypeMilestone : labels.mineRowTypeApproval,
            type === kind,
            // Converting to what it already is does nothing; a milestone asks first — it drops the start date.
            kind === type ? act(() => undefined)
              : kind === 'milestone' ? () => onStage('milestone')
                : act(() => void onCommand({ type: 'task.convert', tenantId: card.tenantId, taskId: card.id, kind })))),
          onlineItem('subtask', words.convertSubtask, 'fa-diagram-project', () => onStage('parent')),
          onlineItem('note', words.convertNote, 'fa-note-sticky', () => onStage('note')),
          onlineItem('space', words.convertSpace, 'fa-folder-tree', () => onStage('space')),
        ],
      };
      case 'parent': return {
        label: words.convertSubtask,
        items: (parents ?? []).map((option) => ({ key: String(option.id), label: option.title, onPress: verb('parent', { parent_task_id: option.id, at: 'end' }) })),
      };
      case 'spaces': {
        const hasSubtasks = (facts?.preview.subtasks ?? 0) > 0;
        return {
          label: words.addToBoard,
          items: [
            ...(hasSubtasks ? [{ key: 'include', label: words.includeSubtasks, role: 'menuitemcheckbox' as const, checked: includeSubtasks, stays: true, onPress: () => setIncludeSubtasks(!includeSubtasks) }] : []),
            ...(facts?.targets ?? []).map((target) => ({
              key: `to-${target.spaceId}`, label: target.isPersonal ? words.personalSpace : target.name,
              onPress: act(() => void onCommand({ type: 'task.link', tenantId: card.tenantId, taskId: card.id, spaceId: target.spaceId, ...(hasSubtasks ? { includeSubtasks } : {}) })),
            })),
          ],
        };
      }
      default: return { label: labels.mineRowMenu, items: menuItems() };
    }
  };

  const drawn = panel === null ? null : panelItems();
  const open = state !== null;

  return <>
    {props.bare !== true && <View dataSet={{ mineRowMenu: '' }} style={{ alignSelf: 'center' } as const}>
      <Pressable
        role="button"
        accessibilityLabel={labels.mineRowMenu}
        accessibilityState={{ expanded: open }}
        onPress={() => (open ? onClose(true) : props.onOpen())}
        style={[styles.trigger, open && styles.triggerOpen]}
        testID={testID === undefined ? undefined : `${testID}-trigger`}
      >
        <Text style={styles.glyph}>⋯</Text>
      </Pressable>
    </View>}
    {drawn && state && <MenuPanel keys label={drawn.label} items={drawn.items} place={state.place} bare={props.bare === true}
      redraw={parents} onClose={onClose} onMeasure={props.onMeasure} testID={testID === undefined ? undefined : `${testID}-panel`} />}
  </>;
}

/**
 * `web/menu/row.ts`'s `SHORTCUTS`, by this menu's item keys — the task menu's
 * acts (its `boards` is `spaces` here, its `rank:urgent` the rank's own key)
 * and the agenda block menu's (`block-done`/`-undone`/`-open`/`-remove`).
 * The web's note and file menus draw none, so neither do these.
 */
const SHORTCUTS: Record<string, string> = {
  duplicate: 'D', 'follow-up': 'F', complete: 'Space', approve: 'A', convert: 'C', priority: 'P', spaces: 'S',
  open: 'O', delete: 'Backspace', indent: 'I', outdent: 'U', 'copy-link': 'L', urgent: '1', high: '2', medium: '3', low: '4',
  done: 'Space', undone: 'Space', remove: 'Backspace',
};

/** `row.ts`'s `tokenForEvent()` with digits: bare keys only, Delete is Backspace. */
function tokenFor(event: KeyboardEvent): string | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const key = event.key;
  if (key === ' ' || key === 'Spacebar') return 'Space';
  if (key === 'Backspace' || key === 'Delete') return 'Backspace';
  return /^[a-z0-9]$/i.test(key) ? key.toUpperCase() : null;
}

/** The device's calendar day — the reader's day wherever a host did not hand one down. */
export function deviceDay(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** `row.ts`'s `hintFor()`. */
const hintFor = (token: string): string => token === 'Backspace' ? '⌫' : token === 'Space' ? t('key_space') : token;

/**
 * One menu panel — the list, its keys (Escape closes, the arrows walk, and
 * with `keys` each act's own letter, hinted on its row), focus in as it
 * opens, and a bare panel's height reported so its parent can place it.
 * Every desktop row menu draws through this: the task's, the note's and the
 * file's (`RowMenus.tsx`).
 */
export function MenuPanel({ label, items, place, bare, keys = false, redraw, onClose, onMeasure, testID }: {
  label: string; items: Item[]; place: RowMenuPlace; bare: boolean;
  /** The task and block menus' letters — `row.ts`'s `SHORTCUTS`. */
  keys?: boolean;
  /** Anything else that changes what is drawn — the parents arriving. */
  redraw?: unknown;
  onClose(restore: boolean): void; onMeasure?(height: number): void; testID?: string;
}): React.ReactElement {
  const tokens = useTokens();
  const panelRef = useRef<HTMLElement | null>(null);
  const drawnKey = label + items.map(item => item.key).join('|');
  /** A row's key, or none — none on a row that cannot act, as `row.ts` draws it. */
  const keyOf = (item: Item): string | null => keys && item.disabled !== true && !item.separator ? SHORTCUTS[item.key] ?? null : null;
  const live = useRef({ items, keyOf });
  live.current = { items, keyOf };

  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.stopPropagation();
        event.preventDefault();
        onClose(true);
        return;
      }
      // Stopped as well as prevented: the chrome's bare `s`/`q` and a
      // focused row's own Space must not act a second time.
      const token = isTyping(event.target) ? null : tokenFor(event);
      const hit = token === null ? undefined : live.current.items.find(item => live.current.keyOf(item) === token);
      if (hit) {
        event.stopPropagation();
        event.preventDefault();
        hit.onPress?.();
        return;
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const found = [...(panelRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? [])];
      if (found.length === 0) return;
      event.preventDefault();
      const at = found.indexOf(document.activeElement as HTMLElement);
      const next = event.key === 'ArrowDown' ? (at + 1) % found.length : (at <= 0 ? found.length : at) - 1;
      found[next].focus();
    }
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  // Focus moves INTO the panel as it opens, and into each submenu in turn.
  useEffect(() => {
    panelRef.current?.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])')?.focus();
  }, [drawnKey, redraw]);

  // A bare panel re-placed for what it now holds: a long submenu may need the
  // other side of its anchor, and always scrolls inside the room it has.
  useLayoutEffect(() => {
    const height = panelRef.current?.scrollHeight ?? 0;
    if (bare && height > 0) onMeasure?.(height);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per drawn list
  }, [drawnKey, redraw]);

  const styles = StyleSheet.create({
    panel: {
      position: 'absolute', zIndex: 31, minWidth: 220, paddingBlock: 4,
      borderRadius: 10, borderWidth: 1, borderStyle: 'solid', borderColor: tokens.line, backgroundColor: tokens.surface,
      shadowColor: tokens['shade-deep'], shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.14, shadowRadius: 20,
    },
    item: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBlock: 7, paddingInline: 12 },
    itemHovered: { backgroundColor: tokens['surface-2'] },
    icon: { width: 16, fontSize: 13, lineHeight: 18, fontFamily: tokens['font-sans'], color: tokens.muted, textAlign: 'center' },
    text: { flex: 1, fontSize: 13, fontWeight: 600, fontFamily: tokens['font-sans'], lineHeight: 18, color: tokens.ink },
    danger: { color: tokens.brick },
    muted: { color: tokens.muted, fontWeight: 500 },
    detail: { fontSize: 12, lineHeight: 18, fontFamily: tokens['font-sans'], color: tokens.muted },
    separator: { height: 1, marginBlock: 4, backgroundColor: tokens.line },
    // `app.css`'s `.tasks-menu-key`, and its red on the delete row.
    key: { marginLeft: 'auto', minWidth: 18, paddingInline: 5, borderWidth: 1, borderStyle: 'solid', borderColor: tokens.line, borderRadius: 4,
      backgroundColor: tokens['surface-2'], fontSize: 11, lineHeight: 15, fontFamily: tokens['font-sans'], color: tokens.muted, textAlign: 'center' },
    keyDanger: { borderColor: tokens.brick, color: tokens.brick, backgroundColor: 'transparent' },
    // `app.css`'s `.tasks-menu-quick`: one row, the buttons sharing it, 34px tall.
    quick: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingInline: 4, paddingBlock: 2 },
    quickItem: { flex: 1, minWidth: 30, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 7 },
    quickHovered: { backgroundColor: tokens['accent-tint'] },
    quickDanger: { backgroundColor: tokens['brick-tint'] },
    quickIcon: { fontSize: 15, lineHeight: 18, fontFamily: tokens['font-sans'], color: tokens.muted },
  });

  return <View
      ref={panelRef as never}
      role="menu"
      accessibilityLabel={label}
      dataSet={{ mineRowMenu: '' }}
      style={[styles.panel, bare && ({ position: 'fixed', overflowY: 'auto' } as never), place as never]}
      testID={testID}
    >
      {items.map((item) => item.separator
        ? <View key={item.key} role="separator" style={styles.separator} />
        : item.quick
        ? <View key={item.key} role="group" accessibilityLabel={item.label} style={styles.quick}>
          {item.quick.map(entry => <Pressable
            key={entry.key}
            role="menuitem"
            accessibilityLabel={entry.label}
            dataSet={{ tip: entry.label ?? '' }}
            onPress={() => entry.onPress?.()}
            style={(pressState) => [styles.quickItem, (pressState.hovered || pressState.focused) && (entry.danger === true ? styles.quickDanger : styles.quickHovered)]}
          >
            <Text style={styles.quickIcon}><i className={`fas ${entry.icon}`} aria-hidden="true" /></Text>
          </Pressable>)}
        </View>
        : item.pick
        ? <View key={item.key} role="menuitem" accessibilityLabel={item.label} style={styles.item}>
          <Text style={styles.icon}><i className={`fas ${item.icon}`} aria-hidden="true" /></Text>
          <Text style={styles.text}>{item.label}</Text>
          <input type="date" aria-label={item.label} min={item.pick.min} data-snooze-date
            onChange={event => { if (event.target.value) item.pick!.onPick(event.target.value); }} />
        </View>
        : <Pressable
          key={item.key}
          role={item.role ?? 'menuitem'}
          accessibilityLabel={item.label}
          accessibilityState={{ disabled: item.disabled === true, ...(item.role && item.role !== 'menuitem' ? { checked: item.checked === true } : {}) }}
          disabled={item.disabled === true}
          onPress={() => { if (item.disabled !== true) item.onPress?.(); }}
          style={(pressState) => [styles.item, pressState.hovered && item.disabled !== true && styles.itemHovered]}
        >
          <Text style={styles.icon}>{item.checked === true ? <i className="fas fa-check" aria-hidden="true" /> : item.icon ? <i className={`fas ${item.icon}`} aria-hidden="true" /> : ''}</Text>
          <Text style={[styles.text, item.danger === true && styles.danger, item.disabled === true && styles.muted]} title={item.detail}>{item.label}</Text>
          {item.detail !== undefined && item.detail !== '' && <Text style={styles.detail}>{item.detail}</Text>}
          {keyOf(item) !== null && <Text aria-hidden style={[styles.key, item.danger === true && styles.keyDanger]}>{hintFor(keyOf(item)!)}</Text>}
          {item.submenu === true && <Text style={styles.detail}>›</Text>}
        </Pressable>)}
    </View>;
}

/**
 * `convertToNote()`/`convertToSpace()`'s answer (`row.ts`), the drawer's and
 * the row menu's alike: said, and on to what the task became.
 */
export function becomeElsewhere(online: RowPort['online'], on: Card, verb: 'to-note' | 'to-space', onMade?: (made: MadeRef) => void, locale?: string): void {
  const words = taskDetailLabels(locale ?? desktopLocale());
  const made = verb === 'to-note'
    ? online(on, 'to-note', {}).then(answer => answer && { kind: 'note' as const, id: answer.note_id, said: words.convertedToNote })
    : online(on, 'to-space', {}).then(answer => answer && { kind: 'space' as const, id: answer.space_id, said: words.convertedToSpace });
  void made.then(answer => {
    if (!answer) return;
    flash(answer.said, 'success');
    onMade?.({ kind: answer.kind, tenantId: on.tenantId, id: answer.id });
  });
}

/** A menu's gap from the window's edge. */
const EDGE = 8;

/**
 * Where a bare panel sits against its anchor: below when `tall` fits there or
 * below is the roomier side, above otherwise — and never taller than the side
 * it takes, scrolling inside. Right-aligned under the ⋯, left at a pointer.
 */
export function placeFor(anchor: RowMenuAnchor, tall: number): RowMenuPlace {
  const high = window.innerHeight;
  const below = high - anchor.bottom - EDGE;
  const above = anchor.top - EDGE;
  const x = anchor.pointer ? { left: anchor.left } : { right: document.documentElement.clientWidth - anchor.right };
  return below >= tall || below >= above
    ? { ...x, top: anchor.bottom, maxHeight: Math.max(below, 0) }
    : { ...x, bottom: high - anchor.top, maxHeight: Math.max(above, 0) };
}

/**
 * The open row's facts off the port — re-read whenever `reread` changes (a new
 * projection), so a sync that changes the reader's role or the row's pending
 * state while the menu is open changes what it offers. A row that left the
 * view, or no port, closes the menu.
 */
export function useRowMenuFacts(key: string | null, card: Card | undefined, port: RowPort | undefined, close: () => void, reread: unknown): RowFacts | null {
  const [facts, setFacts] = useState<{ key: string; facts: RowFacts } | null>(null);
  useEffect(() => {
    if (key === null) return undefined;
    if (!card || !port) { close(); return undefined; }
    let live = true;
    port.facts(card).then(next => { if (live) setFacts({ key, facts: next }); }, () => { if (live) close(); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opened row and per projection
  }, [key, port, reread]);
  return facts !== null && facts.key === key ? facts.facts : null;
}

/**
 * A press anywhere outside the menu closes it — `Users.tsx`'s rule. Any
 * row's ⋯ (`data-row-menu`) counts as inside, so it swaps rows in one press.
 * A scroll closes it, unless it is the panel's own; so does a resize.
 */
export function useRowMenuDismiss(open: boolean, close: () => void): void {
  const closer = useRef(close);
  closer.current = close;
  useEffect(() => {
    if (!open) return undefined;
    const inside = (target: EventTarget | null, also = ''): boolean =>
      target instanceof Element && target.closest(`[data-mine-row-menu]${also}`) !== null;
    const dismiss = (event: Event): void => { if (!inside(event.target, ', [data-row-menu], [data-note-menu-open]')) closer.current(); };
    const scrolled = (event: Event): void => { if (!inside(event.target)) closer.current(); };
    const resized = (): void => closer.current();
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', resized);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', resized);
    };
  }, [open]);
}

/**
 * The confirms a row menu opens, over the whole screen: `row.ts`'s delete
 * preview, `applyConvert()`'s milestone question (a milestone is a single
 * date) and `convertToNote()`/`convertToSpace()`'s danger confirms before
 * the online verb. `onDone` is the menu closing because an answer was given.
 */
export function RowMenuDialogs({ stage, card, facts, labels, locale, onCommand, onOnline, onDone, onCancel }: {
  stage: RowMenuPanel | RowMenuDialog | null; card: Card; facts: RowFacts | null; labels: WorkLabels; locale?: string;
  onCommand?(command: DesktopCommand): unknown; onOnline(verb: 'to-note' | 'to-space'): void; onDone(): void; onCancel(): void;
}): React.ReactElement | null {
  const words = taskDetailLabels(locale ?? desktopLocale());
  const target = { tenantId: card.tenantId, taskId: card.id };
  const glyph = (name: string) => <i className={`fas ${name}`} aria-hidden="true" />;
  if (stage === 'delete' && facts) return <TaskDeleteHost
    labels={labels}
    locale={locale}
    preview={facts.preview}
    icon={glyph('fa-trash')}
    onDelete={(subtasks) => { onDone(); void onCommand?.({ type: 'task.delete', ...target, ...(subtasks ? { subtasks } : {}) }); }}
    onCancel={onCancel}
  />;
  if (stage === 'milestone') return <DeleteConfirmHost
    labels={labels} busy={false} danger={false}
    title={words.confirmMilestone} titleId="mine-row-milestone-title"
    costs={[words.confirmMilestoneCost]} confirmLabel={words.confirmMilestoneGo} icon={glyph('fa-diamond')}
    onConfirm={() => { onDone(); void onCommand?.({ type: 'task.convert', ...target, kind: 'milestone' }); }}
    onCancel={onCancel}
  />;
  if (stage === 'note' || stage === 'space') return <DeleteConfirmHost
    labels={labels} busy={false}
    title={stage === 'note' ? words.confirmNote : words.confirmSpace} titleId="mine-row-convert-title"
    body={[stage === 'note' ? words.confirmNoteBody : words.confirmSpaceBody]}
    costs={stage === 'note' ? [words.confirmNoteKeeps, words.confirmNoteLoses] : [words.confirmSpaceSubtasks, words.confirmSpaceGrants, words.confirmSpaceLoses]}
    confirmLabel={stage === 'note' ? words.confirmNoteGo : words.confirmSpaceGo}
    icon={glyph(stage === 'note' ? 'fa-note-sticky' : 'fa-layer-group')}
    onConfirm={() => { onDone(); onOnline(stage === 'note' ? 'to-note' : 'to-space'); }}
    onCancel={onCancel}
  />;
  return null;
}
