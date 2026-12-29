/**
 * Capture, as a sheet over whatever the reader was looking at — the shared
 * quick-add engine (`@piju/ui/components/app/quickAdd/`) drawn by the phone.
 *
 * ⚠️ THE SAME BOX THE WEB AND THE DESKTOP DRAW, NOT A PHONE COMPOSER. The
 * parse, the five pickers, the sigil menu, the multi-line split and the
 * status line with Undo are `quickAddState.ts`'s; this file is the container
 * `QuickAddBox`'s contract asks for — the icons, the day words, the file
 * picker — and the port, which answers out of the local store and queue
 * through `localQuickAddPort()` rather than over HTTP.
 *
 * ⚠️ IT STAYS OPEN AFTER A SAVE, AS THE WEB'S DOES. The engine clears the
 * field and keeps the box up for the next task; the status line says where
 * the last one went and offers Undo. The scrim and the back gesture close it,
 * and closing KEEPS THE DRAFT — somebody stepping away from a half-written
 * task finds it again on the next open.
 *
 * ⚠️ IT FLOATS: a rounded card with air on all four sides, just above the
 * keyboard, because a card with a shadow reads as temporary and this is.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, Keyboard, KeyboardAvoidingView, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardState } from 'react-native-keyboard-controller';
import { StackActions, useNavigation, usePreventRemove } from '@react-navigation/native';

import { Button, Host, Image, Label, Menu } from '@expo/ui/swift-ui';
import { accessibilityLabel, foregroundStyle, frame, menuOrder, tint } from '@expo/ui/swift-ui/modifiers';
import type { Schedule } from '@piju/core/actions/write';
import { QuickAddBox, type QuickAddBarMenu } from '@piju/ui/components/app/quickAdd/QuickAddBox';
import { localQuickAddPort } from '@piju/ui/components/app/quickAdd/localPort';
import {
  acceptQuickAddOption, activateQuickAddOption, addQuickAddFiles, changeQuickAddLine, changeQuickAddNote,
  changeQuickAddValue, clearQuickAdd, clearQuickAddDate, closeQuickAdd, configureQuickAddPort, dismissQuickAddMenu,
  dropQuickAddLink, forgetQuickAdd, resetQuickAddCaches, unaimQuickAdd,
  openQuickAdd, openQuickAddPanel, openQuickAddWhen, pasteIntoQuickAdd, pickQuickAddBoard, pickQuickAddDay,
  pickQuickAddLength, pickQuickAddPriority, pickQuickAddQuickDay, pickQuickAddRepeat, pickQuickAddSection,
  pickQuickAddTime, quickAddBoardGroups, quickAddCells, quickAddRepeatText, quickAddVocabulary,
  quickAddDestinationIsDefault, quickAddVocabularyKnown, readQuickAdd, rejectQuickAddMark, keepQuickAddText, pickQuickAddSuggestion, removeQuickAddFile, removeQuickAddLine,
  setQuickAddChrome, stepQuickAddMonth, submitQuickAdd, subscribeQuickAdd, toggleQuickAddLabel,
  type Answer,
} from '@piju/ui/components/app/quickAdd/quickAddState';
import type { Month } from '@piju/ui/components/app/quickAdd/quickAddSpec';
import type { QuickAddIcon } from '@piju/ui/components/app/quickAdd/quickAddView';
import { quickAddChrome } from '@piju/ui/generated/quick-add';
import { realIdFor } from '@piju/core/store/store';
import { daysBetween } from '@piju/core/when/day';
import { AttachmentError, type Pickable } from '@piju/core/wire/attachments';

import { attach, pickDocument, pickMedia } from '../attach';
import { Glyph, ICON, type IconName } from '../icons';
import { deviceRandomBytes } from '../platform';
import { SharedTokens } from '../SharedTokens';
import { useApp, type App } from '../state';
import { strings } from '../strings';
import { activeScheme, colour, radius, shadow, space, themed } from '../theme';
import { CORNER, ChoiceMenu } from './ContextMenu';
import { nav, useSheet } from './host';
import type { WhenSheetProps } from './WhenSheet';

/**
 * The board (and, D24, the parent) the open sheet was summoned over — what
 * `pageBoard()` answers the engine.
 */
let pageBoard: { spaceId: number; sectionId?: number | null; parentTaskId?: number | null; parentClientToken?: string | null } | null = null;

/**
 * Push Capture as a root-stack route (D20, D22 — Capture is no longer a
 * `Modal`). `pageBoard` null lands in the personal space; `parentTaskId`
 * presets Add subtask (D24) and keeps the board picker on the parent's own
 * board — see `CaptureSheet`'s `boardGroups` below.
 */
export function openCapture(
  pageBoard?: { spaceId: number; sectionId?: number | null } | null,
  parent?: { id: number; clientToken: string | null } | null,
  /** `Y-m-d` preset as the due date — the phone month's "Add task" on a day. */
  due?: string | null,
  /** Plan my day's empty hour: the time written after the day (the length is the stored default's). */
  at?: { time: string } | null,
): void {
  // ⚠️ ONE BOX: a double tap on the Fab (or Add subtask) would push two.
  if (!nav.isReady() || nav.getRootState()?.routes.some((one) => one.name === 'capture')) return;

  nav.dispatch(StackActions.push('capture', {
    spaceId: pageBoard?.spaceId, sectionId: pageBoard?.sectionId ?? null,
    parentTaskId: parent?.id ?? null, parentClientToken: parent?.clientToken ?? null, due: due ?? null, at: at ?? null,
  }));
}

/**
 * How long to wait for a create to reach the server before an attach gives up.
 *
 * ⚠️ FOUR SHORT TRIES RATHER THAN ONE LONG ONE, because what is waited for is
 * another drain finishing rather than one request; past about three seconds
 * the honest answer is that the task is saved and the file is not.
 */
const ATTACH_TRIES = 4;
/** How long Android's keyboard gets to arrive before the field asks again. */
export const KEYBOARD_WAIT_MS = 600;
const ATTACH_WAIT_MS = 700;
/**
 * ponytail: the remainder a `fitToContents` sheet's own reserved
 * home-indicator pad leaves uncovered once the icon bar is shifted down by
 * `insets.bottom` alone (device check, 2026-09-23) — a flat top-up rather
 * than a second measurement this component has no route to (the reservation
 * is native, invisible to JS). Revisit if a device reports a visible gap or
 * overlap `SheetChrome`'s own translate doesn't already explain.
 * 16 → 0 (owner, 2026-10-01): the bar sat too close to the keys.
 */
const BAR_SETTLE = 0;

/**
 * Put a held file on a task this phone has just queued.
 *
 * ⚠️ THE CREATE HAS TO REACH THE SERVER BEFORE THE FILE CAN. The task has a
 * NEGATIVE id nobody else has heard of and the upload takes a real one, so the
 * queue is drained and the row found again by its `client_token`, which
 * survives the rename a local id does not. And the store is POLLED rather than
 * asked once: `syncNow()` returns at once while a sync is already in flight,
 * and whichever drain settles the create is the one that writes the id.
 *
 * ⚠️ OFFLINE IS SAID, NEVER QUEUED. §8 scopes an offline attachment queue out:
 * a photo waiting for a cell is a file this app owns for days. The task is
 * saved, which is the half that matters, and the status line says the file is
 * not.
 */
async function attachHeld(app: App, ref: { tenantId: number; clientToken: string }, file: Pickable): Promise<Answer> {
  let real: number | null = null;

  for (let tries = 0; tries < ATTACH_TRIES && real === null; tries += 1) {
    await app.syncNow();
    real = await realIdFor(app.db, ref.tenantId, ref.clientToken);

    if (real === null) {
      await new Promise((wake) => setTimeout(wake, ATTACH_WAIT_MS));
    }
  }

  if (real === null) {
    return { success: false, error: strings.attachNeedsSignal };
  }

  try {
    await attach(app, ref.tenantId, real, file);
    app.touch();

    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof AttachmentError ? error.message : strings.attachFailed };
  }
}

/**
 * Wire the engine to this phone — called by `Shell`, once.
 *
 * ⚠️ ONE PORT PER ACCOUNT, AND A NEW ACCOUNT STARTS FROM NOTHING. The engine
 * is module state: a sign-out keeps the same database file, so without
 * `forgetQuickAdd()` the next person to pair would open the last one's draft,
 * boards and Undo. The port is rebuilt only then — NOT on a change of
 * language, which only swaps the words — because the port holds the map from
 * a minted id to its task, and losing it breaks Undo and Open on the line the
 * reader is looking at.
 *
 * ⚠️ AND THE BOARDS ARE ASKED FOR AGAIN AFTER EVERY SYNC. The engine reads
 * them once per process; a phone pulls, so a board made on the web — or the
 * first pull after an install — would otherwise never reach the picker.
 *
 * ⚠️ `app` IS READ THROUGH A REF. The context object is replaced on every
 * write and sync, and a port holding the one it was built with would
 * `touch()` a revision nobody reads any more.
 *
 * ⚠️ `openTask` POPS CAPTURE AND PUSHES THE TASK IN ONE UPDATE (S3, D20/D22):
 * Capture is a root-stack route now, not a `Modal` racing its own dismissal,
 * so `Shell` hands in a callback that does both in a single dispatch —
 * see `openFromCapture` there.
 */
export function usePhoneQuickAdd(
  app: App,
  openTask: (ref: { tenantId: number; id: number; clientToken: string | null }) => void
): void {
  const latest = useRef(app);
  latest.current = app;

  useEffect(() => {
    forgetQuickAdd();
    configureQuickAddPort(localQuickAddPort({
      db: app.db,
      random: deviceRandomBytes,
      openTask: (ref) => openTask(ref),
      changed: () => latest.current.touch(),
      locale: () => latest.current.locale,
      weekStart: () => latest.current.first,
      pageBoard: () => pageBoard,
      attach: (ref, file) => attachHeld(latest.current, ref, file as Pickable),
    }));
  }, [app.db, app.pairing, openTask]);

  // Declared after the port, so a new account gets its words back in the same commit.
  useEffect(() => {
    setQuickAddChrome(quickAddChrome[app.locale] ?? quickAddChrome.en);
  }, [app.db, app.pairing, openTask, app.locale]);

  useEffect(() => {
    resetQuickAddCaches();
  }, [app.syncedAt]);
}

/** The Font Awesome marks the box names, as this app's own glyphs. */
const QUICK_ADD_ICONS: Record<string, IconName> = {
  'fas fa-calendar-day': 'when', 'fas fa-calendar-plus': 'when', 'fas fa-table-columns': 'board',
  'fas fa-flag': 'priority', 'fas fa-tag': 'label', 'fas fa-layer-group': 'section', 'fas fa-xmark': 'close',
  'fas fa-link': 'link', 'fas fa-delete-left': 'erase', 'fas fa-paperclip': 'attach', 'fas fa-plus': 'add',
  'fas fa-align-left': 'note', 'fas fa-check': 'tick', 'fas fa-chevron-down': 'expand',
  'fas fa-chevron-left': 'back', 'fas fa-chevron-right': 'forward', 'fas fa-clock': 'time',
  'fas fa-hourglass-half': 'length', 'fas fa-repeat': 'repeat', 'fas fa-sun': 'day', 'fas fa-moon': 'evening',
  'fas fa-cloud-arrow-up': 'upload', 'fas fa-bolt': 'urgent', 'fas fa-angles-up': 'high',
  'fas fa-equals': 'medium', 'fas fa-angle-down': 'expand',
  'fas fa-ellipsis': 'more', 'fas fa-arrow-up': 'send', 'fas fa-user': 'person',
};

// ⚠️ THE LOOK IS THE BOX'S TO STATE: an SVG glyph inherits no colour, and the
// bar's icons light up once set (`QuickAddIconLook`).
const icon: QuickAddIcon = (glyph, look) => {
  const name = QUICK_ADD_ICONS[glyph];

  return name ? <Glyph name={name} size={look?.size ?? ICON.tiny} color={look?.color ?? colour.inkSoft} /> : null;
};

/** The box's actions and ranks as SF Symbols, for the native bar menus. */
const SF: Record<string, string> = {
  note: 'text.alignleft', attachment: 'paperclip', section: 'square.stack.3d.up', repeat: 'repeat',
  label: 'tag', assignee: 'person', 'fas fa-ellipsis': 'ellipsis', 'fas fa-flag': 'flag',
};

/** A rank's flag — the priority panel's own tones (urgent brick, high gold). */
const rankTint = (rank: string): string =>
  rank === 'urgent' ? colour.brick : rank === 'high' ? colour.gold : rank === 'low' ? colour.muted : rank === 'none' ? colour.faint : colour.inkSoft;

/**
 * ⚠️ THE BAR'S ⋯ AND PRIORITY ARE A UIMENU ON iOS (owner — TickTick's and
 * Todoist's popovers): a system card over the page with glass, and the title
 * keeps the keyboard, where the in-sheet card grew the sheet. Android keeps
 * the box's own card: Compose's `DropdownMenu` wants a Compose trigger and
 * XML icons this app does not ship.
 */
export function barMenu(menu: QuickAddBarMenu, attach: { media: string; file: string; pick: (which: 'media' | 'file') => void }): React.ReactNode {
  const row = (item: QuickAddBarMenu['items'][number]) => {
    if (item.name === 'attachment') {
      return (
        <Menu key={item.name} label={item.label} systemImage={SF.attachment}>
          <Button label={attach.media} systemImage="photo.on.rectangle" onPress={() => attach.pick('media')} />
          <Button label={attach.file} systemImage="doc" onPress={() => attach.pick('file')} />
        </Menu>
      );
    }

    if (menu.name === 'priority') {
      return (
        <Button key={item.name} onPress={item.onPress} modifiers={[tint(rankTint(item.name))]}>
          <Label title={item.chosen ? `${item.label} ✓` : item.label} icon={<Image systemName="flag.fill" color={rankTint(item.name)} />} modifiers={[foregroundStyle(rankTint(item.name))]} />
        </Button>
      );
    }

    return <Button key={item.name} label={item.label} systemImage={SF[item.name] as never} onPress={item.onPress} />;
  };

  const glyph = SF[menu.glyph] + (menu.lit ? '.fill' : '');

  return (
    // ⚠️ `ignoreSafeArea`: THE SLOT SITS ON THE KEYBOARD, and SwiftUI lifted its
    // label clear of the keys' safe area — half a slot above the RN icons.
    <Host ignoreSafeArea="all" colorScheme={activeScheme()} style={{ width: 44, height: 44 }}>
      <Menu
        label={<Image systemName={glyph as never} size={20} color={menu.lit ? colour.accent : colour.muted} modifiers={[frame({ width: 44, height: 44 })]} />}
        // ⚠️ FIXED: UIKit otherwise puts the first row nearest the trigger, Urgent at the bottom.
        modifiers={[accessibilityLabel(menu.label), menuOrder('fixed')]}
      >
        {menu.items.map(row)}
      </Menu>
    </Host>
  );
}

/** A Due picked in the When sheet, written back as the sentence's own tokens. */
export function writeWhen(patch: Schedule): void {
  if (patch.due_date !== undefined) {
    if (patch.due_date === null) {
      clearQuickAddDate();

      return;
    }

    pickQuickAddDay(patch.due_date);
  }

  if (patch.due_time !== undefined) pickQuickAddTime(patch.due_time);
  if (patch.duration_minutes !== undefined) pickQuickAddLength(patch.duration_minutes);
}

/** Seven two-letter heads, from the reader's first day (ISO 1|6|7) — the web host's `weekdayHeads()`. */
function weekdayHeads(locale: string, first = 1): string[] {
  return Array.from({ length: 7 }, (_, day) => {
    try {
      return new Date(2024, 0, first + day).toLocaleDateString(locale, { weekday: 'short' }).slice(0, 2);
    } catch {
      return String(day);
    }
  });
}

function monthHeading(month: Month | null, locale: string): string {
  if (month === null) return '';

  try {
    return new Date(month.year, month.month - 1, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  } catch {
    return `${month.month}/${month.year}`;
  }
}

/**
 * The date pill's word — `web/dueLabel.ts`'s `label()`, whose rules the web
 * box shows: Today, Tomorrow, the weekday within six days, else "27 Aug"
 * (with the year when it is not this one). Never the time; the web's pill
 * does not say it either.
 *
 * ponytail: yesterday reads as a date here where the web says "Yesterday" —
 * the bundle carries no such word. A past date typed into a capture is rare.
 */
function datePill(due: string | null, today: string, locale: string, words: { today: string; tomorrow: string }): string | null {
  if (due === null) return null;

  const away = daysBetween(today, due);

  if (away === 0) return words.today;
  if (away === 1) return words.tomorrow;

  try {
    const date = new Date(`${due}T12:00:00`);

    if (away > 1 && away <= 6) return date.toLocaleDateString(locale, { weekday: 'long' });

    const said = `${date.getDate()} ${date.toLocaleDateString(locale, { month: 'short' })}`;

    return due.slice(0, 4) === today.slice(0, 4) ? said : `${said} ${due.slice(0, 4)}`;
  } catch {
    return due;
  }
}

/**
 * A keystroke — or a paste, which is how a newline gets here.
 *
 * ⚠️ THE PHONE HAS NO PASTE EVENT, SO A NEWLINE ARRIVING IS THE PASTE. The web
 * host hands `pasteIntoQuickAdd()` the clipboard and the selection; here the
 * inserted run is recovered by diffing against what the box held, and the
 * selection it replaced is what the common prefix and suffix leave.
 *
 * ⚠️ jsdom's `<input>` strips a newline before any listener sees it, so the
 * suite drives this function rather than the field — and a native single-line
 * field may do the same, which is a device check, not a settled fact.
 *
 * ponytail: the caret is taken as the end of the sentence — `@piju/ui`'s
 * `TextInput` has no selection channel — so the sigil menu follows typing at
 * the end and not an edit in the middle. Upgrade path: an `onSelectionChange`
 * on the primitive.
 */
export function changeCaptureValue(value: string): void {
  if (value.includes('\n')) {
    const was = readQuickAdd().value;
    let head = 0;

    while (head < was.length && head < value.length && was[head] === value[head]) head += 1;

    let tail = 0;

    while (tail < was.length - head && tail < value.length - head && was[was.length - 1 - tail] === value[value.length - 1 - tail]) tail += 1;

    if (pasteIntoQuickAdd(value.slice(head, value.length - tail), head, was.length - tail)) return;

    value = value.replace(/\s*\n\s*/g, ' ');
  }

  changeQuickAddValue(value, value.length);
}

export function CaptureSheet({ pageBoard: over = null, parentTaskId = null, parentClientToken = null, due: presetDue = null, at: presetAt = null, onClose }: {
  /** The board (and section) the sheet was opened over; null lands in the personal space. */
  pageBoard?: { spaceId: number; sectionId?: number | null } | null;
  /** D24: preset for "Add subtask", opened over the drawer. */
  parentTaskId?: number | null;
  /** The parent's create token, so a drain renaming a local parent is followed. */
  parentClientToken?: string | null;
  /** `Y-m-d` written as the sentence's date token once the box opens (`pickQuickAddDay`, the date picker's own write). */
  due?: string | null;
  /** Written after `due`: the hour and its length (Plan my day's empty hour). */
  at?: { time: string } | null;
  onClose: () => void;
}): React.ReactElement | null {
  const app = useApp();
  const navigation = useNavigation();
  const state = useSyncExternalStore(subscribeQuickAdd, readQuickAdd, readQuickAdd);
  const [picking, setPicking] = useState(false);
  const opened = useRef(false);
  const titleRef = useRef<{ focus: () => void; blur?: () => void } | null>(null);
  const openWhen = useSheet<WhenSheetProps>('whenSheet');

  // ⚠️ DUE IS ITS OWN SHEET ON THE PHONE (owner — TickTick, Todoist): the
  // keys go down while it is up, and come back to the title after ✓ or ✕ —
  // blur first, because focusing a focused field raises nothing, and late
  // enough that the sheet above has gone.
  const openDue = useCallback(() => {
    const parsed = readQuickAdd().parsed;

    Keyboard.dismiss();
    openWhen({
      value: { due_date: parsed?.dueDate ?? null, due_time: parsed?.dueTime ?? null, duration_minutes: parsed?.dueDuration ?? null },
      today: app.today,
      onSet: writeWhen,
      onClose: () => {
        setTimeout(() => { titleRef.current?.blur?.(); titleRef.current?.focus(); }, KEYBOARD_WAIT_MS);
      },
    });
  }, [openWhen, app.today]);

  // ⚠️ THE FIELD ASKS FOR THE KEYBOARD ITSELF (`autoFocus`), so it rises with
  // the sheet. ANDROID ONLY, A CHEAP NET: a `Modal` was its own window and
  // dropped that request; a `transparentModal` route lives in the Activity's
  // window, so it should not — but a field can still hold focus with no
  // keyboard. So: no `keyboardDidShow` within KEYBOARD_WAIT_MS of the mount
  // (the push; `focus` fires there too, not at transition end) and it is asked
  // again, blur first because focusing a focused field raises nothing.
  // `isFocused()` is NOT consulted — focused-without-keyboard is the case.
  // ⚠️ iOS: `autoFocus` fires while the formSheet's view is not yet in a
  // window, and UIKit drops a first-responder request made there — the owner's
  // phone opened with no keyboard. So the field is asked again every frame
  // until it holds focus (the keyboard then rises with the sheet), with the
  // presentation's end as the last word.
  useEffect(() => {
    if (Platform.OS !== 'ios') return;

    let frames = 0;
    let frame = 0;
    const ask = (): void => {
      const field = titleRef.current as { focus: () => void; isFocused?: () => boolean } | null;

      if (field?.isFocused?.()) return;
      field?.focus();
      if (++frames < 30) frame = requestAnimationFrame(ask);
    };

    frame = requestAnimationFrame(ask);
    const end = navigation.addListener('transitionEnd' as never, () => {
      const field = titleRef.current as { focus: () => void; isFocused?: () => boolean } | null;

      if (!field?.isFocused?.()) field?.focus();
    });

    return () => { cancelAnimationFrame(frame); end(); };
  }, [navigation]);

  useEffect(() => {
    if (Platform.OS !== 'android' || Keyboard.isVisible()) return;

    const sub = Keyboard.addListener('keyboardDidShow', () => { sub.remove(); clearTimeout(wait); });
    const wait = setTimeout(() => {
      sub.remove();
      titleRef.current?.blur?.();
      titleRef.current?.focus();
    }, KEYBOARD_WAIT_MS);

    return () => { sub.remove(); clearTimeout(wait); };
  }, []);

  useEffect(() => {
    pageBoard = over ? { ...over, parentTaskId, parentClientToken } : null;

    // ⚠️ AN EMPTY BOX STARTS OVER, SO IT LANDS WHERE IT WAS OPENED. The engine
    // keeps its destination across a close — that is how a half-written task
    // keeps its board — so an untouched one is cleared, or a capture on a
    // board would land wherever the last one did. A kept draft opened as a
    // SUBTASK keeps its words but goes to the parent's board (D24).
    const was = readQuickAdd();

    if (was.value === '' && was.note.trim() === '' && was.files.length === 0 && was.lines === null) {
      clearQuickAdd();
    } else if (parentTaskId !== null) {
      unaimQuickAdd();
    }

    if (openQuickAdd()) {
      opened.current = true;
      if (presetDue) pickQuickAddDay(presetDue);

      if (presetAt) pickQuickAddTime(presetAt.time);
    } else {
      onClose();
    }

    return () => closeQuickAdd();
    // Opened once per mount; the screen remounts the sheet to reopen it.
  }, []);

  // ⚠️ READ LIVE, NOT FROM THE RENDER. The effect above opens the box in the
  // same commit this one runs in, before the render that would show it open.
  useEffect(() => {
    if (opened.current && !readQuickAdd().open) onClose();
  }, [state.open, onClose]);

  const bundle = quickAddChrome[app.locale] ?? quickAddChrome.en;
  // ⚠️ MEMOISED, BECAUSE THIS RENDERS ON EVERY KEYSTROKE. Seven
  // `toLocaleDateString` calls per character is seven formatter builds on
  // Hermes, whose `Intl` is far slower than a browser's; the heads change only
  // with the language, the month and the pill only with what they read.
  const weekdays = useMemo(() => weekdayHeads(app.locale, app.first), [app.locale, app.first]);
  const monthLabel = useMemo(() => monthHeading(state.month, app.locale), [state.month, app.locale]);
  const due = state.parsed?.dueDate ?? null;
  const pill = useMemo(() => datePill(due, app.today, app.locale, {
    today: bundle.labels.quickToday, tomorrow: bundle.labels.quickTomorrow,
  }), [due, app.today, app.locale, bundle]);

  // ⚠️ D24: WHILE A PARENT IS PRESET, THE BOARD PICKER STAYS ON ITS BOARD —
  // filtered here rather than in the engine, which knows nothing of a parent.
  // By `spaceId`: the personal board's `id` is the word 'personal'. A `/board`
  // typed elsewhere still moves it, and then files a task of its own
  // (`localPort`'s `mapPayload`).
  const allBoardGroups = quickAddBoardGroups();
  const boardGroups = parentTaskId !== null && over
    ? allBoardGroups
      .map((group) => ({ ...group, boards: group.boards.filter((one) => Number(one.spaceId) === over.spaceId) }))
      .filter((group) => group.boards.length > 0)
    : allBoardGroups;

  // ⚠️ PEELS ONE LAYER, AS ESCAPE DOES ON THE WEB — the file-attach choice
  // menu, then the sigil menu, then an open picker — never the whole sheet.
  // `true` means it consumed the back/swipe; the route's own `beforeRemove`
  // below stops there and lets nothing further close the sheet itself.
  const back = (): boolean => {
    if (picking) {
      setPicking(false);

      return true;
    }

    const now = readQuickAdd();

    if (now.options.length > 0) {
      dismissQuickAddMenu();

      return true;
    }

    if (now.panel !== null) {
      openQuickAddPanel(now.panel);

      return true;
    }

    return false;
  };

  // ⚠️ D22: A SWIPE OR BACK WITH THE MENU OR A PANEL OPEN PEELS ONE LAYER
  // INSTEAD OF CLOSING — native sheets make the swipe possible again (Q9),
  // and this is what stops it from skipping straight past an open picker.
  //
  // ⚠️ `usePreventRemove`, NOT A RAW `beforeRemove` LISTENER (device check):
  // a plain listener's `event.preventDefault()` stops the JS-side removal,
  // but iOS's own interactive swipe had already started tearing the native
  // sheet down — "The screen 'capture' was removed natively but didn't get
  // removed from JS state". `usePreventRemove`'s condition is read BEFORE
  // the gesture is allowed to start (`preventNativeDismiss`, D22), which is
  // what actually cancels it. Nothing to peel: the condition is false, nothing
  // is prevented, and the mount-cleanup effect above (`closeQuickAdd()`) is
  // the whole of what runs.
  //
  // ⚠️ `state.open` TOO: the ✕ closes the box with the menu still up, and the
  // pop that follows must not be eaten, or an empty sheet stays. And ONLY A
  // BACK OR A SWIPE (`GO_BACK`/`POP`) PEELS: Open's `reset` is let through —
  // re-dispatched, which the router does not stop here a second time.
  const hasLayer = picking || state.options.length > 0 || state.panel !== null;

  usePreventRemove(state.open && hasLayer, ({ data }) => {
    const gesture = data.action.type === 'GO_BACK' || data.action.type === 'POP';

    if (!(gesture && back())) navigation.dispatch(data.action);
  });

  if (!state.open) return null;

  const { labels } = bundle;
  const vocabulary = quickAddVocabulary();

  const choose = async (pick: () => Promise<Pickable | null>) => {
    setPicking(false);

    try {
      const file = await pick();

      if (file) addQuickAddFiles([file]);
    } catch (error) {
      Alert.alert(error instanceof AttachmentError ? error.message : strings.attachFailed);
    }
  };

  return (
    <SheetChrome>
      <SharedTokens>
        <QuickAddBox
              labels={labels}
              quickWords={bundle.quickWords}
              presentation="mobile"
              icon={icon}
              titleInputRef={(node) => { titleRef.current = node; }}
              onOpenDue={openDue}
              barMenu={Platform.OS === 'ios' ? (menu) => barMenu(menu, {
                media: strings.attachMedia,
                file: strings.attachFile,
                pick: (which) => void choose(which === 'media' ? pickMedia : pickDocument),
              }) : undefined}
              weekdays={weekdays}
              monthLabel={monthLabel}
              filePicker={picking ? (
                <ChoiceMenu
                  afterDismiss
                  at={CORNER}
                  closeLabel={strings.cancel}
                  choices={[
                    { value: 'media', label: strings.attachMedia },
                    { value: 'file', label: strings.attachFile },
                  ]}
                  onChoose={(pick) => void choose(pick === 'media' ? pickMedia : pickDocument)}
                  onClose={() => setPicking(false)}
                />
              ) : null}
              onOpenFilePicker={() => setPicking(true)}
              value={state.value}
              caret={state.caret}
              parsed={state.parsed}
              note={state.note}
              lines={state.lines}
              linesEpoch={state.linesEpoch}
              datePillLabel={pill}
              keysChord=""
              destination={state.destination}
              destinationIsDefault={quickAddDestinationIsDefault()}
              vocabularyKnown={quickAddVocabularyKnown()}
              boardGroups={boardGroups}
              sections={vocabulary.sections}
              availableLabels={vocabulary.labels}
              people={vocabulary.admins}
              panel={state.panel}
              when={state.when}
              month={state.month}
              cells={quickAddCells(state.month, app.first)}
              repeatText={quickAddRepeatText()}
              options={state.options}
              activeOption={state.activeOption}
              suggestions={state.suggestions}
              onPickSuggestion={pickQuickAddSuggestion}
              onKeepAsText={keepQuickAddText}
              files={state.files.map((held) => ({ key: held.key, name: held.file.name, size: (held.file as Pickable).size ?? 0 }))}
              link={state.link}
              status={state.status}
              dropped={state.dropped}
              sending={state.sending}
              dragging={false}
              onChangeValue={changeCaptureValue}
              onChangeNote={changeQuickAddNote}
              onChangeLine={changeQuickAddLine}
              onRemoveLine={removeQuickAddLine}
              onOpenPanel={openQuickAddPanel}
              onOpenWhen={openQuickAddWhen}
              onStepMonth={stepQuickAddMonth}
              onPickDay={pickQuickAddDay}
              onPickQuickDay={pickQuickAddQuickDay}
              onPickTime={pickQuickAddTime}
              onPickLength={pickQuickAddLength}
              onPickRepeat={pickQuickAddRepeat}
              onPickPriority={pickQuickAddPriority}
              onPickBoard={pickQuickAddBoard}
              onPickSection={pickQuickAddSection}
              onToggleLabel={toggleQuickAddLabel}
              onAcceptOption={acceptQuickAddOption}
              onActivateOption={activateQuickAddOption}
              onClearDate={clearQuickAddDate}
              onRejectMark={rejectQuickAddMark}
              onAddFiles={addQuickAddFiles}
              onRemoveFile={removeQuickAddFile}
              onDropLink={dropQuickAddLink}
              onClear={clearQuickAdd}
              onClose={closeQuickAdd}
              onSubmit={submitQuickAdd}
            />
      </SharedTokens>
    </SheetChrome>
  );
}

/**
 * The sheet's own chrome. On iOS Capture is a `formSheet` (D20) — the system
 * already draws the sheet's corners and backdrop and docks it to the
 * keyboard, and pads the home indicator — so this just fills it. On Android, unverified on device, Capture falls back to
 * `transparentModal` with today's known-good floating-card layout, which
 * this now draws itself: the scrim, the keyboard push, the card's own margin.
 */
function SheetChrome({ children }: { children: React.ReactNode }): React.ReactElement {
  const insets = useSafeAreaInsets();
  // ⚠️ ONLY WHILE THE KEYBOARD IS DOWN (adversarial review, device check):
  // this margin clears the gesture bar / home indicator, which the keyboard
  // already covers once it is up — kept while it shows, the card floated a
  // gap above the keyboard instead of sitting on it.
  const [keyboardShown, setKeyboardShown] = useState(() => Keyboard.isVisible());
  // The keyboard's real height, any keyboard — `NoteSheet`'s own read
  // (react-native-keyboard-controller), used below for iOS only.
  const keyboard = useKeyboardState((state) => (state.isVisible ? state.height : 0));

  useEffect(() => {
    if (Platform.OS === 'ios') return undefined;

    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardShown(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardShown(false));

    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  // ⚠️ iOS: the `formSheet` docks to the keyboard itself (D20) — no scrim,
  // no card. NO `flex: 1` (a `fitToContents` sheet measures its content, and
  // a flexed child has no height of its own).
  // ⚠️ A TRANSLATE, NOT A MARGIN OR A PADDING (device check, 2026-09-23):
  // `fitToContents` reserves iOS's own home-indicator pad at the sheet's
  // bottom regardless of the keyboard, which is what left the icon bar
  // floating above the keys — but a NEGATIVE margin meant to take that pad
  // back sank the bar by about twice what it lost (−17pt → ~50pt, −34pt →
  // ~70pt), because `fitToContents` remeasures on any change to margin or
  // padding and the resize amplified it rather than cancelling it (guarded by
  // `CaptureSheet.test.tsx`'s own "leaves iOS's sheet unmargined" case) — and
  // a POSITIVE padding by the keyboard's own height (`NoteSheet`'s shape, for
  // a sheet at a FIXED detent) instead grew what `fitToContents` measures by
  // that much, so the sheet itself docked a full keyboard's height higher and
  // the reserved pad reappeared just as far above the keys as before.
  // `transform` never feeds `fitToContents`' measurement at all — it is a
  // paint-time offset — so shifting the content down by the reserved pad
  // (plus a small measured remainder, `BAR_SETTLE`, that the pad alone left
  // uncovered on a device check) drops the icon bar onto the keyboard without
  // the sheet resizing a second time.
  if (Platform.OS === 'ios') {
    return (
      <View
        testID="capture-sheet"
        collapsable={false}
        style={[styles.sheetIOS, { transform: [{ translateY: keyboard > 0 ? insets.bottom + BAR_SETTLE : 0 }] }]}
      >
        {children}
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      // ⚠️ ANDROID NEEDS ITS OWN BEHAVIOR HERE, NOT `undefined`: nothing else
      // pushes this `transparentModal` route clear of the keyboard, the same
      // 'height' `KeyboardAvoidingView` already documents for a non-fullscreen
      // Android surface.
      behavior="height"
      style={styles.screen}
    >
      <Pressable style={styles.scrim} onPress={closeQuickAdd} />

      {/* Extra air under the card for the Android gesture bar;
          `styles.sheet`'s own `marginBottom` still applies as the floor when
          the inset is zero. Dropped while the keyboard is up. */}
      <View style={[styles.sheet, { marginBottom: space.md + (keyboardShown ? 0 : insets.bottom) }]}>
        {children}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = themed(() => ({
  sheetIOS: { backgroundColor: colour.surface },
  screen: { flex: 1, justifyContent: 'flex-end' },
  scrim: { flex: 1, backgroundColor: 'rgba(15,23,42,0.28)' },
  sheet: {
    backgroundColor: colour.surface,
    // ⚠️ ALL FOUR CORNERS, AND MARGINS — this card is not bolted to anything.
    borderRadius: radius.lg,
    marginHorizontal: space.md,
    marginBottom: space.md,
    ...shadow,
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 12,
  },
}));
