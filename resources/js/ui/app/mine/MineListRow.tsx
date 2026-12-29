/**
 * One row of `/mine`'s list, and the direct sub-tasks folded under it — the
 * Tier A twin of `resources/views/app/partials/list-row.blade.php` (the row)
 * and `list-subtree.blade.php` (its children). Stage 1 drew this row
 * read-only; stage 2b (this file, now) adds the inline edit this page's
 * table of controls always meant: title, priority, due date, assignee,
 * section, labels and a board's own custom fields, matching
 * `resources/js/app/list-inline.js` and `list-fields.js` field by field. See
 * `MineListView.tsx` for how a group of these is assembled and `ListHost.tsx`
 * for where every finished value AND every write callback on
 * `MineListRowTask` comes from — this file draws what it is given and owns
 * only the LOCAL, optimistic state a save needs while it is in flight.
 *
 * ⚠️ EVERY CONTROL IS GREPPED OUT OF THE BLADE, NOT CHOSEN ON MEANING — see
 * `list-row.blade.php`, `list-subtree.blade.php`, `date-field.blade.php`,
 * `label-cell.blade.php` and `field-cell.blade.php` for the markup this file
 * matches glyph for glyph. Where this file draws something the Blade
 * original does not — a `MineInlinePicker` standing in for a real
 * `<select>` — the gap is named where it is drawn, not silently smoothed
 * over.
 *
 * ⚠️ `editing` IS THE WHOLE CONTRACT FOR STAGE 2B. `MineListRowCommon` grew
 * exactly one new field, `editing?: MineRowEditing` — present only on a row
 * this reader may write to, carrying both the RAW seed values a control needs
 * (a real `<select>` has no equivalent of `MinePriorityShape`'s tone-only
 * shape, so this is a second, raw copy of the same fact) and the WRITE
 * callbacks themselves (`MineRowEdit`), built by `resources/js/web/app/mine/
 * useMineRowEdit.ts` and threaded through `task`/`ListHost.tsx` opaquely —
 * neither `MineListView.tsx` nor `MineSectionHead.tsx` (owned by another
 * batch right now) had to change to carry it, because both already pass the
 * whole row object through without reading it.
 *
 * ⚠️ ONE PIECE OF LOCAL STATE PER ROW, `current` — mirrors `serverValue()`/
 * `markSaved()`'s own pairing (`list-inline.js`) without a DOM node to read
 * them off. `current` is what this row now shows, optimistically updated the
 * instant a control commits and rolled back if the write is refused; the
 * value read at commit time IS this row's own `base` for the wire, the exact
 * role `defaultValue`/`option[selected]` play in the original. There is no
 * separate "previous" map: every commit here goes through a named callback
 * with focus already known, so the DOM-focus-vs-programmatic-change split
 * `list-inline.js:730-739` has to reason about does not arise.
 *
 * ⚠️ THE FLASH IS THE ROW'S, NOT THE CELL'S — `flash(row, ok)` in both
 * vanilla files paints the WHOLE `<tr>`, and this file does the same:
 * `is-saved`/`is-refused` become one `flash` state per row, applied to
 * `styles.row`, cleared by a timer rather than a CSS `animation` (`@piju/ui`'s
 * `StyleSheet.create` refuses that property outright — there is no portable
 * fade, only a solid tint that disappears after 1.1s, the vanilla keyframe's
 * own duration).
 *
 * ⚠️ AND A REFUSAL SAYS WHY — REVISED. This docblock used to record the UIkit
 * `warn()` the vanilla `refuse()` path raises as an accepted loss ("a refusal
 * is the red flash and the reverted value alone"). It is not accepted any
 * more and it should never have been: the reader was told a save had failed
 * and never told what the server had said. `MineRowEditing.onRefused` carries
 * the server's own message to `ListHost.tsx`, which raises it through the
 * product's own flash; the word Tier A cannot reach (`app.save_failed`) is
 * that container's fallback, exactly as it is vanilla's.
 *
 * ⚠️ AND A HELD WRITE SAYS SO — the other half of the same block.
 * `list-inline.js:920-924` flashes green AND marks the row when `body.queued`
 * is true, because "flashed green and otherwise indistinguishable from a saved
 * row is the lie this whole feature exists to prevent — somebody closes the
 * laptop on it". `MineListRowCommon.pending` draws that marker; the id set
 * behind it is the host's, so it can be cleared the moment the queue empties.
 *
 * ⚠️ REVISED, STAGE 2B ROUND 2 — THE SECTION PICKER NOW MOVES INTO
 * `.tasks-row-tools`, AND THE PARAGRAPH THIS REPLACES WAS WRONG TO KEEP IT
 * OUTSIDE. That reasoning held only while this page could draw no other part
 * of the cluster ("`MineTaskRow` carries no task-detail URL" — stage 1's own
 * gap); `MineRowEditing.onOpenTask`/`onRowMenu` close it, so the excuse for a
 * "stranger port" no longer applies and Blade's own order
 * (`list-row.blade.php:457-536`) is worth matching exactly: the picker,
 * `open`, then `⋯`, all three hover-revealed together as one cluster. The
 * STATIC, read-only chip (`:423-429`) is a different control and stays
 * exactly where it was — Blade's own comment there is the reason: "a fact
 * does not live in a group that appears on hover". So: an EDITABLE row
 * (`editing !== undefined`) draws the picker INSIDE the cluster and draws no
 * static chip at all; a read-only row draws the static chip in its old
 * place, outside the cluster, and no picker.
 *
 * ⚠️ THAT TEST USED TO BE `editing.ownsPickers`, AND THE FLAG IS GONE —
 * {@see MineRowEditing.sectionOptions} carries the whole argument. In one
 * line: a place is `mine_links` now, which has no tenant, so every editable
 * row on this page can be filed into one of the reader's sections whatever
 * board its task lives on.
 *
 * ⚠️ THE CLUSTER ITSELF IS GATED ON `editing !== undefined`, NOT ON NOTHING —
 * A DELIBERATE NARROWING OF BLADE, NOT AN OVERSIGHT. Blade draws `.tasks-open`
 * and `.tasks-rowmenu` on every row regardless of `$canEdit` ("what is left
 * for a read-only reader — open it, copy its link — is worth a button",
 * `list-row.blade.php:527-528`). This round's own shared contract puts
 * `onOpenTask`/`onRowMenu` on `MineRowEditing`, which a read-only row never
 * carries, so a read-only row draws neither button here. Recorded rather
 * than silently narrowed; a later round can lift the two callbacks onto
 * `MineListRowCommon` if a read-only row is meant to open the drawer too.
 *
 * ⚠️ NO KEYBOARD BEHAVIOUR IS PORTED, BECAUSE NONE EXISTS TO PORT — the
 * stage-2 map's own §4, grep-verified: neither vanilla file binds a single
 * key. What looks like keyboard support in Blade — arrow keys and type-ahead
 * in a picker, Escape closing it — is 100% inherited from a REAL `<select>`,
 * which Tier A cannot draw (`@piju/ui` wraps react-native-web, which has
 * none). `MineInlinePicker`/`MineLabelMenu` are a REBUILD on the one
 * precedent already shipped for this exact gap
 * (`resources/js/ui/app/spaceSettings/InlineSelect.tsx`): Escape closes the
 * open panel (the one keyboard affordance `RowMenu.tsx` already proves costs
 * nothing to add), and nothing else does — no arrow-key roving, no
 * type-ahead, no outside-click dismissal (Tier A has no `document` to listen
 * on, and `InlineSelect.tsx` ships without one too). A title/due/field TEXT
 * control is a real `TextInput`, so it keeps ordinary text-field keyboard
 * behaviour for free; it still commits on blur only, exactly as
 * `list-inline.js` did (the file is deleted now) — Enter does not commit and
 * Escape does not cancel a text edit, because nothing in the file that was
 * ported did either.
 *
 * ⚠️ A DUE DATE IS A DATE FIELD AGAIN — REVISED. This file used to ask for
 * `Y-m-d` as plain text and record the lost calendar as a disclosed gap
 * ("`@piju/ui` has no date-type input at all"). That premise held; the
 * conclusion did not. `MineDueCell` below draws Blade's own shape — the WORDS
 * as the control, `date-field.blade.php`'s first line — and asks Tier B for
 * the picker itself through `MineRowEditing.renderDateInput`, the same
 * injection `icon` already is. `ListHost.tsx` supplies a real
 * `<input type="date">`; a native host supplies its own, which is what makes
 * the pattern portable rather than a web escape hatch. `editing.formatDue`
 * (a closure over the async-loaded `DueLabel` translator) is what the words
 * are, so "Saturday"/"Tomorrow" keeps matching the rest of the page.
 *
 * ⚠️ AND A DUE DATE OPENS THE PRODUCT'S OWN PANEL WHERE THE HOST HAS ONE —
 * REVISED AGAIN, AND THE PARAGRAPH ABOVE WAS STILL ONE STEP SHORT. A native
 * date field is what a NATIVE host offers; it is not what the page being
 * ported did. `app-my-tasks-6.js:55-68` loaded `web/schedule/picker.ts` and
 * `schedule-cell.js` on the Blade `/mine`, and `schedule-cell.js:297-380`
 * took the click in the CAPTURE phase — before `date-field.js:239-251`'s
 * bubble handler — so `showPicker()` never ran there and the native input was
 * only where the day was kept. Both vanilla files, and the Blade `/mine` they
 * ran on, are gone since round 6 (2026-09-18). `MineRowEditing.renderDatePanelCell`
 * is the second seam that follows from that: present, the host draws the whole due
 * cell (`resources/js/web/app/mine/MineDateCell.tsx`, over the one
 * `SchedulePickerHost` every screen shares); absent, everything above stands
 * unchanged.
 *
 * ⚠️ STAGE 2B ROUND 2 — WHAT IS STILL NOT HERE, NAMED RATHER THAN LEFT TO BE
 * REDISCOVERED. Three row states this round did not draw, because none of
 * the machinery that would set them exists on this page yet:
 *   - `is-cursor` (`app.css:22313-22319`) — a keyboard "current row" cursor,
 *     driven by `web/cursor/row.ts`, which this page has no React equivalent of.
 *   - `is-open` (`app.css:22324-22330`) — the row whose drawer is showing;
 *     there is no drawer on `/mine` yet for one to be open in.
 *   - `is-resorted` (`app.css:6622-6627`) — the brief accent flash a row gets
 *     landing in a new position after a re-sort; `resort.js`'s own job, not
 *     ported here.
 * All three want the SAME visual language this round already ships
 * (`styles.rowFocused`'s accent ring, `styles.rowPicked`'s accent tint) —
 * whichever round adds the machinery behind them can very likely reuse those
 * two styles rather than inventing new ones.
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type Style, type StyleProp } from '@piju/ui';

import { useTokens } from '../../tokens';
import { priorityTick, SUBTASK_TICK_GLYPH } from '@piju/ui/components/app/task/priorityTick';
import type { AvatarShape, TaskKind } from '@piju/ui/components/app/TaskRow';
import { Avatar } from '../Avatar';
import { LabelChip, type LabelChipShape } from '../LabelChip';
import { type DateChipShape } from '../DateChip';
import { type MineColumn, mineColumnWeight } from '@piju/ui/components/app/mine/MineColumnHead';
import { MineInlinePicker, type MineOption } from './MineInlinePicker';
import { MineLabelMenu, MinePersonalChip, type MineLabelOptionShape } from '@piju/ui/components/app/mine/MineLabelMenu';

export type { MineOption } from './MineInlinePicker';

/** The "Task visibility" cell — `list-row.blade.php`'s `TaskSort::SPACE` case (`:751-761`). */
export interface MineVisibilityShape {
  /**
   * `Space::isPersonal()` for this row's own board — REVISED, finding 2.
   * This used to be `row.spaceId === ` the common `space` key's `id` (is
   * this row on the ACTIVE workspace's own personal board), which drew a
   * shared-board glyph for a row on any OTHER workspace's personal board —
   * a reader in more than one workspace has one of those per workspace. See
   * `ListHost.tsx`'s own `resolveVisibility()` docblock for the fuller
   * reasoning; the name stays (this is the shape's only reader, the cell
   * switch below choosing `fas fa-lock` vs `fas fa-users` off it), only the
   * fact it carries changed.
   */
  ownBoard: boolean;
  /**
   * The finished word: `js.visibility_only_me` ("Only me") on the reader's
   * own board, the board's own (untranslated) name otherwise — REVISED, this
   * used to say `js.personal_task` ("Personal task"). `list-row.blade.php:751-755`
   * draws a lock glyph and `__('app.visibility_only_me')` for the reader's
   * own board; `MineWire::completeSpaces()`'s own docblock names
   * `personal_task` instead, but the parity rule this port follows is what
   * Blade DRAWS, not what an adjacent docblock says it draws — see
   * `ListHost.tsx`'s own `resolveVisibility()` docblock for the fuller
   * reasoning.
   */
  label: string;
}

export interface MineAssigneeShape {
  name: string;
  avatar: AvatarShape;
}

export interface MineCollaboratorShape {
  id: number;
  name: string;
  avatar: AvatarShape;
}

export interface MinePriorityShape {
  /** Already translated — see this file's own docblock on the row-vocabulary gap. */
  label: string;
  tone: 'urgent' | 'high' | 'low';
}

/** One field column's answer — see `ListHost.tsx`'s own docblock on why this is the RAW stored value, not `TaskFieldService::display()`'s formatted one. */
export interface MineFieldCellShape {
  /** Matches a `MineColumn.key` of the form `field.N`. */
  key: string;
  text: string;
  /** A validated hex from `colourMap`, or null/absent for a plain answer. */
  color?: string | null;
}

/**
 * A board's own custom field, in its EDITABLE shape — a second, raw copy of
 * what `MineFieldCellShape` already carries formatted, the same duplication
 * `MinePriorityShape`'s `tone` and `editing.priorityValue` keep for the same
 * reason: a control needs what it can SEED itself from, not what a reader is
 * meant to see.
 */
export interface MineEditableField {
  /** Matches the column's own `field.N` key. */
  key: string;
  fieldId: number;
  type: 'text' | 'number' | 'date' | 'select' | 'checkbox';
  /** The raw stored answer — `''` means no answer, `field-cell.blade.php`'s own `$raw`. */
  value: string;
  /** The field's own name — a control's accessible name, never a translated word. */
  label: string;
  /** `SELECT` only, in definition order, colours already validated (`colourMap`). */
  choices?: MineOption[];
}

/** What a write answered, boiled down to what a control needs to know. */
export interface MineRowEditResult {
  ok: boolean;
  /** Present only when `ok` is false and the server said something worth keeping — raised through `MineRowEditing.onRefused`, which is Tier B's own toast. */
  error?: string | null;
  /**
   * The write is HELD ON THIS MACHINE, not on the server —
   * `list-inline.js:920-924`'s own `body.queued === true`. `ok` is still true
   * (the row keeps the optimistic value and flashes green, exactly as vanilla
   * does), and this ADDS the dashed marker: *"A ROW SHOWING A VALUE THAT IS
   * STILL ON THIS MACHINE SAYS SO."* Only `onUpdate` can ever answer it — it
   * is the one call site carrying `X-Offline-Queue`.
   */
  queued?: boolean;
}

/**
 * What a pasted address in a title box settled as — `list-inline.js:923-1008`,
 * boiled down to what the ROW has to do about it.
 *
 * ⚠️ `null` RATHER THAN THIS SHAPE MEANS NOTHING HAPPENED, and it covers two
 * of vanilla's own cases at once: the clipboard held no sole address (
 * `soleUrl()` answered null, and the paste is an ordinary paste), or the
 * reader typed over the address while the lookup was in flight (`held` false,
 * and `list-inline.js:996` writes nothing at all — *"no title the reader did
 * not confirm, and no source they took away"*).
 */
export interface MineTitlePasteResult {
  ok: boolean;
  /** What the box now holds — the page's own name where the lookup found one, the raw address otherwise. */
  title: string;
  /** `body.source_url` — the STORED column read back, never the one sent; null on a refusal. */
  sourceUrl: string | null;
  error?: string | null;
}

/**
 * Which sort/grouping fact a settled write moved, so Tier B can decide whether
 * the list has to be asked for again.
 *
 * ⚠️ TIER A STATES WHAT CHANGED; TIER B OWNS THE POLICY. Which orders and
 * which grouping this page is under is `MineListProps.sort`/`grouping`'s own
 * fact, and re-deriving `TaskSort`'s nine comparators in TypeScript is exactly
 * the second implementation `list-inline.js:628-634`'s own comment warns
 * about. Settled with the user: after a write that changes a sort-relevant
 * fact, ask the SERVER for the list again — it stays the only place that
 * knows the order.
 *
 * `fact` is a `TaskSort`/`TaskGrouping` key: `'title'`, `'priority'`, `'due'`,
 * `'assignee'`, `'label'`, `'section'` or `'field.<id>'`.
 */
export interface MineRowChange {
  fact: string;
  /**
   * A SECTION MOVE ONLY — whether completion is involved either way.
   * `list-inline.js:807-840`'s own second test: under a grouping that is not
   * the sections, a move is a flash and nothing more UNLESS the task completed
   * or un-completed, because then *"its checkbox, its strikethrough, the
   * counts in the headings and, under `deadline` grouping, which heading it
   * belongs under are all downstream of one bit"* — `body.completed ||
   * row.classList.contains('is-done')`, both halves.
   */
  completionMoved?: boolean;
}

/**
 * What Tier B needs to draw the one control Tier A cannot — a real date field.
 *
 * ⚠️ THE SAME INJECTION `icon` ALREADY IS, AND FOR A STRONGER REASON.
 * `@piju/ui` wraps react-native-web, whose `TextInput` has no `type="date"`
 * mode at all (`TextInputProps` names none), so a Tier A due cell drawing its
 * own box asks a reader on a phone to TYPE thirteen characters where Blade
 * asks them to tap a day. The words stay Tier A's — `date-field.blade.php`'s
 * own *"THE WORDS ARE THE CONTROL"* — and only the picker crosses. A native
 * host supplies its own platform picker here, which is what makes this
 * portable rather than a web escape hatch.
 */
export interface MineDateInputOptions {
  /** `Y-m-d`, or `''` for no date. */
  value: string;
  /**
   * Whether the reader has asked for the picker — `.tasks-date.is-editing`.
   * ⚠️ THE CONTROL IS RENDERED EITHER WAY, NEVER CONDITIONALLY MOUNTED:
   * `date-field.blade.php:67-69` says why, and it is measured rather than
   * cautious — *"the field has to be focusable the instant the label is
   * pressed, and an element that is `display: none` until the same tick
   * cannot take focus in Safari."*
   */
  open: boolean;
  accessibilityLabel: string;
  /** A day was chosen. Tier A closes the picker and commits. */
  onCommit: (next: string) => void;
  /** The field was left with nothing chosen. Tier A closes the picker. */
  onDismiss: () => void;
  testID?: string;
}

/**
 * Everything Tier B needs to draw the WHOLE due cell itself, when the host has
 * the product's own schedule panel to open instead of a date field.
 *
 * ⚠️ THIS IS THE SECOND OF TWO PATHS AND BOTH ARE REAL. `renderDateInput`
 * above is the PORTABLE one: a platform date picker, which is all a native
 * host has. `renderDatePanelCell` is the one the web already had and had
 * stopped using — `resources/js/app/schedule-cell.js:297-380` bound a
 * CAPTURE-phase document click on `[data-date-open]` and opened
 * `window.TasksSchedulePicker` over the Blade `/mine`, so `date-field.js`'s
 * own bubble-phase `showPicker()` never ran there and the native input was
 * STORAGE, not the control (both files, and that Blade page, gone since round
 * 6, 2026-09-18). A React `/mine` that opened the native input was
 * therefore not a port of that page, it was the fallback that page deliberately
 * covers up: no quick days, no month grid, no Time, no Reminder, no Repeat.
 *
 * ⚠️ NOTHING HERE IS RE-DERIVED BY THE HOST. The words are already
 * `editing.formatDue`'s, `overdue` is already `editing.isDueOverdue`'s answer
 * about the value ON SCREEN (not the wire's chip), and both closures are
 * `ListHost.tsx`'s over an async-loaded `DueLabel` and the reader's own day.
 * A host that recomputed either would be a second vocabulary and a second
 * clock for one cell.
 *
 * ⚠️ AND `onClear` IS THE ROW'S OWN INLINE WRITE, NOT THE PANEL'S. On the
 * Blade page the ✕ was `date-field.js:216-236` (gone since round 6,
 * 2026-09-18), which emptied the hidden input and dispatched `change` —
 * `list-inline.js` saved it, so the ✕ earned that page's optimistic value,
 * its green/red row flash, its held-write marker and its re-sort. Only the
 * panel's own Clear button goes to
 * `/items/{id}/schedule`. Routing the ✕ there too would look identical and
 * silently drop all four.
 */
export interface MineDatePanelCellOptions {
  /** `Y-m-d`, or `''` for no date — this row's own live value, not the wire's. */
  value: string;
  /** `editing.formatDue(value)` — finished words, `''` when there is no day. */
  said: string;
  /** `editing.isDueOverdue(value, done)`, already asked. */
  overdue: boolean;
  /** This row's own live completion state — `date-field.blade.php`'s `data-done`. */
  done: boolean;
  /**
   * `vocabulary.dueField` — the accessible name of a cell that HOLDS a date.
   * An empty one is named by `addLabel` instead: `date-field.blade.php:64-65`
   * names the empty cell by its invitation and the filled one by its field.
   */
  accessibilityLabel: string;
  /** `vocabulary.addDueDate` — an empty cell's accessible name AND its title. */
  addLabel: string;
  /** `vocabulary.clearDate` — the ✕'s name and its tooltip. */
  clearLabel: string;
  /** The ✕ was pressed — the row's own `commitUpdate('due_date', 'due', '')`. */
  onClear: () => void;
  /**
   * A day was written by the panel itself, and this row now holds it.
   *
   * ⚠️ WITHOUT THIS THE CELL WOULD KEEP THE OLD DAY. This row's `current` is
   * re-seeded from props only when the seed itself moves by value (a live
   * redraw), which is right for a control that owns its own optimistic value —
   * but the panel writes to `/items/{id}/schedule` behind this file's back, so
   * nothing here would ever hear about it. `''` for a day that has gone.
   *
   * ⚠️ IT IS TWO OF `schedule-cell.js:346-372`'s FOUR ACTS, NOT THREE — a
   * comment here claimed three until review counted them. That handler writes
   * the day back, marks the REPEAT, flashes the row and re-sorts it; this
   * callback can do the first and the flash, because they are the row's own
   * optimistic state. The repeat chip is drawn from the wire (`page.repeats`)
   * and the sort is the list's, so the host does both by re-asking — see
   * `ListHost.tsx`'s `afterPanelSave()`.
   */
  onPanelSaved: (day: string) => void;
  testID?: string;
}

/** `TaskController::move()`'s own extra fact — a done section completes the task. */
export interface MineMoveResult extends MineRowEditResult {
  completed: boolean;
}

/** `TaskController::field()`'s own extra fact — the endpoint's normalised answer, written back into the control exactly as `list-fields.js:263-272` does. */
export interface MineFieldSaveResult extends MineRowEditResult {
  value?: string;
}

/**
 * The write side of one row — built by `resources/js/web/app/mine/
 * useMineRowEdit.ts`, which owns every `fetch` this file never makes.
 *
 * ⚠️ `onUpdate` COVERS THREE OF THE SIX EDITS, because Blade's own three do:
 * title, priority and due date all post to the SAME `/items/{id}/update`
 * — the map's own §3 table, one row. `base` is what THIS control's `current`
 * state held before the edit; the caller (this file) supplies it fresh on
 * every call, the same "read serverValue(), never the box" rule
 * `rowBase()` follows.
 */
export interface MineRowEdit {
  onUpdate: (field: 'title' | 'priority' | 'due_date', value: string, base: string) => Promise<MineRowEditResult>;
  /** No `base` — the vanilla endpoint carries none (`list-inline.js:741-750`). */
  onAssign: (assignedTo: number | null) => Promise<MineRowEditResult>;
  onAddCollaborator?: (personId: number) => Promise<MineRowEditResult>;
  /** No `base`. `TasksSectionMove.payload()`'s own shape, home-space only — see the hook's own docblock. */
  onMove: (sectionId: number | null) => Promise<MineMoveResult>;
  /** No `base`. Checkbox `'1'`/`''`, else `String(value ?? '')` — the caller's job, not the hook's. */
  onField: (fieldId: number, value: string) => Promise<MineFieldSaveResult>;
  /** No `base`. The WHOLE set, never a delta. */
  onLabels: (labelIds: number[]) => Promise<MineRowEditResult>;
  /**
   * The second `/update` call, and the one that is NOT held —
   * `list-inline.js:967-1008`. `{title, source_url}`, no `base`, no offline
   * header; the answer's own `body.source_url` comes back so the glyph points
   * at the STORED address rather than the one sent.
   */
  onPasteLink: (title: string, sourceUrl: string) => Promise<MineTitlePasteResult>;
}

/**
 * Everything a row needs to draw and drive its own controls — present only
 * on a row this reader may edit. A component reads its PRESENCE rather than
 * re-deriving `canEdit`, the same convention `MineTaskRow.canEdit` itself
 * already set on the wire.
 */
export interface MineRowEditing {
  /**
   * `'low'|'medium'|'high'|'urgent'` — seeded `'medium'` when the wire sent
   * nothing, because `MineTaskRow.priority`'s own docblock says why the wire
   * cannot tell an explicitly-`medium` row from a never-set one ("Absent
   * means `'medium'`"). A real `<select>` would default to its FIRST option
   * (`'low'`) for a genuinely null priority until touched — an obscure native
   * quirk this picker does not reproduce; either way, the first press settles
   * it to a real value server-side.
   */
  priorityValue: 'low' | 'medium' | 'high' | 'urgent';
  /** `Y-m-d`, or `''` for no date — `serverValue()`'s own string-or-empty shape. */
  dueValue: string;
  assignedTo: number | null;
  sectionId: number | null;
  /**
   * The ids currently on this row — `resolveLabels()`'s own source, restated
   * raw.
   *
   * ⚠️ THE UNION SINCE STAGE 2B'S PERSONAL LABELS: this row's BOARD labels
   * (`labelIds`, resolved against `labelOptions`) followed by the reader's
   * OWN (`mineLabelIds`, resolved against `mineLabelOptions`). One array,
   * because `onLabels` takes one array — see `MineLabelMenu`'s own docblock
   * on why the split is the transport's job and not this component's. Ids do
   * not collide: both vocabularies are rows of the same `labels` table.
   */
  labelIds: number[];
  /** This board's templated fields, editable shape — empty when the board has none. */
  fields: MineEditableField[];
  /**
   * `Unsectioned` first, then the reader's own sections.
   *
   * ⚠️ ON EVERY EDITABLE ROW NOW, AND `ownsPickers` IS GONE WITH THE REASON
   * IT EXISTED. That flag said "this row is on the board this page arranges",
   * because a place used to be `space_links.section_id` — composite-FK'd to
   * `(task_id, tenant_id)`, so filing a colleague's task into one of the
   * reader's columns was a write the server could only refuse. A place is
   * `mine_links` now: keyed on `(user_id, task_id)`, no tenant, so every row
   * on this page can be filed into one of the reader's sections whatever
   * board it lives on — dev-docs/2026-09-13-pijuapp-one-my-tasks.md §6.2, and
   * §12 of the document it supersedes, which names this as an explicit
   * acceptance criterion rather than a side effect.
   *
   * ⚠️ THE ASSIGNEE PICKER IS NOT PART OF THAT CHANGE. Who holds a task on
   * somebody else's board is that board's question, and `assigneeOptions`
   * below still answers it the way it always has.
   */
  sectionOptions: MineOption[];
  /**
   * `Unassigned` first, then whoever this row's board offers.
   *
   * ⚠️ NOT `[]` OFF THIS BOARD ANY MORE, AND THE GATE WAS A DEFECT.
   * `list-row.blade.php:580-670` draws an editable assignee `<select>` for
   * ANY `$canEdit` row; `$ownsPickers` decides only whether the options are
   * PRE-FILLED from `$assignable` or fetched lazily — a row on a colleague's
   * board renders with whoever holds it and asks
   * `GET /spaces/{space}/assignable` the first time its menu opens
   * (`assignee-pick.js:302-345`). This port had gated the picker itself, so a
   * task on somebody else's board was read-only. See `onAssigneeMenu`.
   */
  assigneeOptions: MineOption[];
  /** The people who can be added as collaborators. */
  collaboratorOptions?: MineOption[];
  /** Whether collaborators can be added to this row (false for tasks strictly on personal board). */
  canAddCollaborators?: boolean;
  /**
   * This row's collaborator menu just opened — Tier B asks that row's OWN board
   * for its people, once per board.
   */
  onCollaboratorMenu?: () => void;
  /**
   * This row's assignee menu just opened — Tier B asks that row's OWN board
   * for its people, once per board. `assignee-pick.js:290-300`: *"ONE REQUEST
   * PER SPACE, NOT PER ROW."*
   */
  onAssigneeMenu: () => void;
  /** This row's own board's label vocabulary — `space_id === null || space_id === row.spaceId`, filtered wire-side, never fetched. See `MineLabelMenu`'s own docblock. */
  labelOptions: MineLabelOptionShape[];
  /**
   * The reader's OWN label vocabulary — `page.mineLabels`, the same set on
   * every row because it belongs to the person and not to a board. Absent or
   * empty draws the single ungrouped menu this row has always drawn.
   */
  mineLabelOptions?: MineLabelOptionShape[];
  /**
   * `window.TasksDateField.relabel()`'s own job, ported as a pure function: a
   * raw `Y-m-d` in, the same human phrase `DateChip`/the read-only due cell
   * already show, out. A closure over `ListHost.tsx`'s own async-loaded
   * `dueWords` — Tier A calls it as an opaque function, exactly as it already
   * calls `icon()`, and never learns what is behind it.
   */
  formatDue: (value: string) => string;
  /**
   * Whether the date this row now holds is late — `date-field.js:52-67`'s own
   * `overdue(value, done, today)`, ported as a closure for the same reason
   * `formatDue` is: Tier A has no clock and must not derive a person's day
   * from a browser `Date` (AGENTS.md's `HostClock` rule).
   *
   * ⚠️ IT IS ASKED OF THE LIVE VALUE, NOT OF THE WIRE'S `due` CHIP. That
   * chip's tone was decided server-side against the date the response
   * carried; the instant a reader changes the date it is stale, and
   * `date-field.js` (gone since round 6, 2026-09-18) repainted `.is-overdue`
   * on every relabel for exactly that reason. `done` is the half a
   * comparison against today cannot know — *"a
   * task finished last week is not overdue, it is finished, and painting it
   * red says the reader still owes something they have already delivered"* —
   * so the row passes its own current completion state in.
   */
  isDueOverdue: (value: string, done: boolean) => boolean;
  write: MineRowEdit;

  // ── The three things a settled write has to tell Tier B ────────────────
  /**
   * The write is sitting in the outbox. Tier B marks every OTHER element on
   * the document drawing this task (`web/seams.ts`'s `markTaskPending`) and
   * remembers the id, so `pending` below comes back down until the queue
   * empties. See `MineRowEditResult.queued`.
   */
  onQueued: () => void;
  /**
   * The server refused, and said why. `list-inline.js:737`'s own
   * `warn(error.message || t('save_failed'))` — the row's red flash and the
   * reverted value are this file's half; the SENTENCE is Tier B's, because
   * neither the toast nor the fallback word is reachable from Tier A.
   */
  onRefused: (error: string | null) => void;
  /**
   * A write settled and moved a fact. Tier B decides whether that means the
   * list must be asked for again — see `MineRowChange`.
   */
  onSaved: (change: MineRowChange) => void;

  /**
   * A paste landed in this row's title box. Tier B recognises a sole address,
   * asks for the page's name, swaps it into the box and writes both — the
   * whole of `list-inline.js:940-1008`, which needs the real `<input>` and the
   * real `ClipboardEvent` and therefore cannot live here.
   *
   * ⚠️ `base` IS WHAT THE BOX GOES BACK TO IF THE WRITE IS REFUSED —
   * `serverValue(input)`'s own role. Tier B restores the DOM box (it holds
   * the element); this file restores its own `current` and flashes red.
   *
   * Answers `null` where nothing happened at all — see `MineTitlePasteResult`.
   */
  onTitlePaste: (event: ClipboardEvent, base: string) => Promise<MineTitlePasteResult | null>;

  /**
   * The real date control — see `MineDateInputOptions`.
   *
   * ⚠️ ON `MineRowEditing` AND NOT BESIDE `icon`, unlike `renderSourceLink`,
   * and the split is the difference between a CONTROL and a FACT: only a row
   * this reader may write to has a date picker at all, while any row at all
   * may carry a source.
   */
  renderDateInput: (options: MineDateInputOptions) => React.ReactNode;

  /**
   * The WHOLE due cell, drawn by the host — see `MineDatePanelCellOptions`.
   *
   * ⚠️ OPTIONAL, AND ITS ABSENCE IS NOT A DEGRADED PAGE. Present, this file
   * draws no words, no `renderDateInput` and no ✕ for the due column: the host
   * owns all three, because the panel it opens has to be anchored on a real
   * element and Tier A can measure none. Absent, the cell is exactly what it
   * was — the words over `renderDateInput` — which is what a native host and
   * every fixture written before this seam get.
   */
  renderDatePanelCell?: (options: MineDatePanelCellOptions) => React.ReactNode;

  // ⚠️ `onOpenTask` AND `onRowMenu` USED TO BE HERE AND ARE NOW ON
  // `MineListRowCommon` — read that shape's own docblock. Hung off EDITING,
  // they drew nothing on a row this reader may not edit, where Blade draws
  // both and argues for it in the file (`list-row.blade.php:525-528`). Found
  // by review, 2026-09-10.
}

interface MineListRowCommon {
  onToggleDone?: (id: number) => void;
  /** The tick and ○ refuse presses while the host is busy. The web never sets it. */
  disabled?: boolean;
  id: number;
  title: string;
  done: boolean;
  /**
   * The row's own way into the drawer — `list-row.blade.php:514-519`'s
   * `.tasks-open`.
   *
   * ⚠️ ON THE ROW AND NOT ON `editing`, WHICH IS WHERE IT WAS FIRST PUT AND
   * WAS A PARITY REGRESSION. Blade's `<span class="tasks-row-tools">`
   * (`:451`) is UNGATED; only the section picker inside it asks `$canEdit &&
   * $ownsPickers`. The Blade carries the argument in the file: "⚠️ NOT GATED
   * ON $canEdit. The menu draws its own edit-level items against
   * `data-can-edit` on the row; what is left for a read-only reader — open
   * it, copy its link — is worth a button." And of the open button itself:
   * "⚠️ THE ONLY WAY INTO THE DRAWER ON A PHONE, and that is why it exists."
   * Hung off `editing`, a colleague's row on a touch device had no way into
   * the task at all — no button, and no right-click to fall back on. Found by
   * review, 2026-09-10.
   *
   * ⚠️ OPTIONAL, AND ABSENT DRAWS NO BUTTON AT ALL — `TaskRow.tsx:174-192`'s
   * own rule: never a button that presses into nothing.
   */
  onOpenTask?: (id: number) => void;
  /**
   * The row's ⋯ — `list-row.blade.php:530-535`'s `.tasks-rowmenu`. Same
   * ungated rule as `onOpenTask` above, and the same reason.
   *
   * ⚠️ THE BUTTON WEARS `dataSet={{ rowMenu: '', rowMenuFor: String(id) }}`,
   * which is `TaskRow.tsx`'s own established answer to the same problem: a
   * Tier A `Pressable.onPress` carries no rect, so the container measures
   * `[data-row-menu-for="{id}"]` itself to anchor the popup where
   * `web/menu/row.ts` puts it.
   */
  // ⚠️ MOVED HERE FROM `MineListRowTask` — a SUB-TASK row needs every one of
  // these too. `list-subtree.blade.php:107-111` gives a child `data-task-id`,
  // `data-child-of`, `data-depth` and `data-section-id`, and its `<tr>` wears
  // `tasks-row`, which `web/menu/row.ts:460`'s `OPENERS` matches. On the React
  // list the child row wrote no `dataSet` at all, so a sub-task had no menu by
  // ANY route — not the ⋯, not right-click, not long-press — and could not be
  // dragged or opened. Found by review, 2026-09-10.
  // ── Stage 2b round 2 — the row's own DOM contract ───────────────────────
  // The shared cross-batch contract: this file emits these nine as
  // `dataSet` on the row's own outermost `View`, because `rowDrag.ts`
  // (batch A) and `useMineRowMenu.ts` (batch E) read the DOM rather than a
  // React prop — the same reason `list-dnd.js`/`web/menu/row.ts` read `.tasks-
  // row`'s own attributes rather than reaching into a Blade `@php` block.
  // ALL NINE ARE OPTIONAL, so every fixture predating this round keeps
  // passing untouched; `taskRowDataSet()` below states exactly what an
  // absent one means for each key, key by key.
  /** `data-task-type` — `list-row.blade.php:112`'s own `$task->kind()`. Falls back to the required `kind` field (the identical fact) when absent, so no fixture has to restate it. */
  taskType?: TaskKind;
  /** `data-can-arrange` — `:134`'s own `$ownsPickers`. NOT the same fact as `canEdit`; see that attribute's own long comment in the Blade for why a grip needs a third answer. */
  canArrange?: boolean;
  /** `data-space-id` — `:149`. */
  spaceId?: number;
  /**
   * `data-tenant-id` — the desktop's own: its list spans workspaces, and a
   * task id is only unique within one. The web never sets it.
   */
  tenantId?: number;
  /**
   * `data-section-id` — restated at the ROW rather than the `<tbody>`
   * `list.blade.php:1019` draws it on, so `rowDrag.ts` need not walk up to a
   * zone to ask which section a row it is not yet touching belongs to.
   *
   * ⚠️ THREE STATES, NOT TWO. `undefined` (the key absent from `dataSet`
   * entirely) means this list is grouped by something other than section —
   * a derived bucket, where `list.blade.php`'s own comment is explicit that
   * an attribute here "would be a drop zone that quietly pulled tasks out of
   * their sections". `null` means a real, resolved "this row's own board
   * genuinely files it nowhere" — the unsectioned bucket's own legitimate
   * answer, and it draws an EMPTY attribute, not an absent one. Only a
   * definite id draws a populated one.
   */
  sectionId?: number | null;
  /** `data-priority` — `:171`'s raw wire value. Distinct from `priority` (the finished `MinePriorityShape` a chip reads); this is what the DOM contract asks for verbatim, `''` when unset. */
  priorityValue?: 'urgent' | 'high' | 'medium' | 'low' | '';
  /** `data-rank` — `:169`, `TaskSort`'s own tie-break; string or number, both stringified alike. */
  rank?: number | string;
  /**
   * `data-depth` — always `'0'` for a row of THIS type, because a top-level
   * row is never a sub-task; kept optional only so a caller need not restate
   * a constant. `MineListChildTask`'s own `'1'` is `MineListChildRow`'s own
   * row, not this one, and is out of THIS round's scope — see this file's
   * own top docblock on what is and is not ported for a child row.
   */
  depth?: number;
  /**
   * `data-child-of` — kept here for symmetry with the contract's own table,
   * though no caller is expected to set it: a top-level row is never a
   * sub-task, and even a PROMOTED one (`promotedFrom`, above) draws no
   * `data-child-of` in Blade either — grepped, `list-row.blade.php` sets
   * neither `data-depth` nor `data-child-of` anywhere in the file, promoted
   * row included.
   */
  parentId?: number | null;
  /** `data-subtree-height` — `:180`'s own `@isset($subtreeHeight)`. */
  subtreeHeight?: number;
  /**
   * Whether this row may be picked up at all — `list-row.blade.php:54`'s own
   * `$sortable = ($sortable ?? true) && !$isPromoted`, over
   * `list.blade.php:298`'s `$mayDrag = (!isset($sort) || $sort->isManual())
   * && $grouping->isSection()`.
   *
   * ⚠️ THREE CONDITIONS, AND REACT WAS CHECKING ONE. The grip's gate here was
   * `canArrange && editing !== undefined` — `$ownsPickers && $canEdit` — with
   * neither the MANUAL-ORDER clause ("A grip on a list sorted by deadline
   * offers to write a `position` the reader cannot see", `:210-214`) nor the
   * PROMOTED one. And the drag engine's own `itemSelector` matched every
   * top-level wrapper, promoted included, where `list-dnd.js:1636-1641`
   * excludes `.tasks-row--promoted` by name because such a row's membership
   * carries `section_id = null`: "counting it in a section's slots would
   * number every drop after it one too high, and dragging it would ask the
   * endpoint to file a sub-task into a column." Found by review, 2026-09-10.
   *
   * ⚠️ ABSENT MEANS DRAGGABLE, so every fixture written before this keeps its
   * grip. `MineListView` reads the same flag to decide whether to mark the
   * wrapper as an item at all.
   */
  sortable?: boolean;
  onRowMenu?: (id: number) => void;
  /**
   * `list-row.blade.php:48`'s `$hasCheck = $canEdit && !$task->isApproval()`
   * is built from this and `kind` — see this file's own docblock on the
   * control it decides between. A definite boolean, the same convention
   * `done` already keeps: `ListHost.tsx` turns the wire's own omitted-on-
   * false `MineTaskRow.canEdit?: true` into `row.canEdit === true` before it
   * reaches here.
   */
  canEdit: boolean;
  kind: TaskKind;
  labels: LabelChipShape[];
  /**
   * The reader's OWN labels on this row, drawn after the board ones inside a
   * hairline ring — {@see MinePersonalChip}.
   *
   * ⚠️ THE READ-ONLY CELL'S HALF OF THE UNION. An editable row draws both
   * runs through `MineLabelMenu` off `editing.labelIds`; a row this reader
   * may not edit has no `editing` at all, and without this key their own
   * label on somebody else's task would simply not be drawn. Absent means
   * none, so every fixture predating personal labels is unchanged.
   */
  mineLabels?: LabelChipShape[];
  /** Null means unassigned. */
  assignee: MineAssigneeShape | null;
  /** Other people participating in the task. */
  collaborators?: MineCollaboratorShape[];
  due: DateChipShape | null;
  /** Null means medium (or unset) — no chip drawn, `list-row.blade.php:479`'s own rule. */
  priority: MinePriorityShape | null;
  visibility: MineVisibilityShape;
  /** Absent/empty means the page draws no workspace column, or this row's is blank. */
  workspaceName?: string | null;
  /**
   * Only on the "Snoozed & someday" list: when the task comes back
   * (`Until Fri 17` / `Someday`) and the control that puts it back on the
   * reader's lists. Words and write are the host's.
   */
  held?: { chip: string; backLabel: string; onBack: () => void };
  fields: MineFieldCellShape[];
  blockedCount: number;
  /** `tChoice('blocked_flag', blockedCount)` — see this file's own docblock. */
  blockedTooltip: string;
  /**
   * Present only when this reader may write to this row — stage 2b. `undefined`
   * draws every cell exactly as stage 1 did; every existing fixture in this
   * file's own tests omits it and is untouched by anything below.
   */
  editing?: MineRowEditing;
  /**
   * A value on this row has not left the machine — `.is-outbox-pending`
   * (`app-offline.css:99`), drawn as this file's own `styles.pending`.
   *
   * ⚠️ THE HOST'S FACT, NOT THE ROW'S, and that is what makes it correct.
   * The marker comes OFF when the queue empties, which is one moment for every
   * marker at once (`web/offline/offline.ts:1898`) — a row holding its own boolean
   * could never hear it, and a row the window has unmounted could not keep it.
   */
  pending?: boolean;
  /**
   * `Task::sourceLink()` — the address a pasted URL filed under
   * `tasks.source_url`, drawn as the link glyph beside the name
   * (`list-row.blade.php:300`).
   *
   * ⚠️ THE WIRE DOES NOT CARRY IT YET, and that is a stage-1 gap this file
   * cannot close on its own: `MineWire`'s row shape has no `source_url` key,
   * so a row that ALREADY has a source draws no glyph until a later pass adds
   * one server-side. What this field does close is the half that is this
   * page's own — a source given HERE, by pasting an address into the name,
   * paints its glyph immediately instead of staying invisible until a reload.
   */
  sourceUrl?: string | null;
}

/**
 * A direct sub-task, one level under a top-level row —
 * `list-subtree.blade.php`'s own shape. No repeat chip, no shared-board badge,
 * no promoted-parent chip: none of those three is drawn for a child row in
 * Blade either (grepped `list-subtree.blade.php` for `data-repeat-chip`,
 * `fa-layer-group` and `tasks-row-parent` — none present). Its own controls
 * ARE the same shape as a top-level row's, gated on `$childCanEdit`/
 * `$childOwnsPickers` rather than `$canEdit`/`$ownsPickers`
 * (`list-subtree.blade.php:66`, `:174`) — `editing` covers both.
 */
export interface MineListChildTask extends MineListRowCommon {
  /**
   * Absent means this child has no sub-tasks of its own.
   * `list-subtree.blade.php:255-264`: a child never gets its own twisty — a
   * SIGN, not a disclosure, because the list only ever draws two levels. The
   * count itself follows the identical "filtered children" rule as a
   * top-level row's `subCount`.
   */
  nestedCount: { done: number; total: number } | null;
  /** Open, non-trashed direct children, UNFILTERED — never `nestedCount`, which is the filtered sign above. Draws `SUBTASK_TICK_GLYPH` inside the checkbox when > 0 and the child is not done. */
  openSubtasks?: number;
}

/** A top-level row. */
export interface MineListRowTask extends MineListRowCommon {
  /**
   * Bulk selection, from the host.
   *
   * ⚠️ THE TICK STANDS IN PLACE OF THE GRIP AND THE COMPLETION BOX, not
   * beside them — `list-row.blade.php:189-195` says why in its own words:
   * "Three controls down the left of every name — drag it, close it, pick it
   * — is a cell nobody reads at a glance, and two of the three mean nothing
   * at any one moment." Blade swaps them with CSS on `.is-selecting`; a
   * component swaps them by drawing one or the other.
   *
   * ⚠️ `onPick` TAKES NO EVENT, AND THAT IS DELIBERATE. `@piju/ui`'s
   * `Pressable.onPress` is zero-argument on purpose — no SyntheticEvent
   * crosses into Tier A, because React Native has none — so the host tracks
   * Shift itself and `pick(id)` reads it there.
   */
  selecting?: boolean;
  picked?: boolean;
  onPick?: (id: number) => void;
  /** Absent or 1 means on one board only — no shared-board badge drawn. */
  boardCount?: number;
  /** `tChoice('on_boards', boardCount)`, present only when `boardCount > 1`. */
  sharedTooltip?: string | null;
  repeats: boolean;
  /** Non-null for a sub-task the filters surfaced standing on its own — `list-row.blade.php:385-393`. */
  promotedFrom?: { id: number; title: string; tooltip: string } | null;
  /**
   * `list-row.blade.php:423-429`'s static section-pick chip — the row's own
   * board section, `null` when the row has none or the server could not
   * resolve its name. TOP-LEVEL ROWS ONLY: `list-subtree.blade.php` draws no
   * `fa-layer-group`/`tasks-section-pick` of any kind for a child (grepped;
   * none present), so this is absent from `MineListChildTask` entirely
   * rather than typed and always null there.
   *
   * ⚠️ NOT THE SHARED-BOARD BADGE — that one is `GLYPH.shared` (`fas fa-clone`)
   * after the title. This chip stays `GLYPH.section` (`fas fa-layer-group`).
   * This one sits OUTSIDE the title line, beside the repeat/blocked/
   * promoted chips, and states which SECTION the row's own board files it
   * under — "on a My tasks row, drawn outside the heading of the board it
   * came from, this is the only place the section is written at all — a
   * FACT" (`list-row.blade.php`'s own comment). Resolved against
   * `MineSectionNames` (`props.ts`), a superset of `sections` covering
   * every section a kept row could name, never against `sections` alone
   * (that catalogue is the READER's own board's only).
   *
   * ⚠️ STAGE 2B: ON AN EDITABLE ROW THIS SLOT DRAWS A PICKER INSTEAD —
   * every one of them now, see this file's own top docblock on why the editable
   * control replaces the fact chip in place rather than living inside
   * `.tasks-row-tools`, which this page does not draw at all.
   */
  sectionName: string | null;
  /** Absent means no children — computed from the FILTERED children, never `subtasksCount`; see `ListHost.tsx`. */
  subCount: { done: number; total: number } | null;
  /** Open, non-trashed direct children, UNFILTERED — never `subCount`, which is the filtered `2/5` sign above. Draws `SUBTASK_TICK_GLYPH` inside the checkbox when > 0 and the row is not done. */
  openSubtasks?: number;
  children: MineListChildTask[];
  /**
   * Whether this branch is unfolded — `list-inline.js:319-366`'s own
   * `sessionStorage` set, hoisted out of this component.
   *
   * ⚠️ IT USED TO BE `useState` IN HERE, AND WINDOWING MADE THAT A DEFECT.
   * A row the window unmounts loses its state, so scrolling an open branch
   * off the top and back shut it — and, because `.tasks-pane` sets
   * `overflow-anchor: none` deliberately (`app-shell.css:102`), the row
   * shrinking on re-mount JUMPED the page under the reader. Blade keeps open
   * branches per space, in `sessionStorage`, and they survive reloads and
   * redraws; `ListHost.tsx` now keeps the same set under the same key.
   *
   * ⚠️ OPTIONAL, AND ABSENT MEANS UNCONTROLLED. A caller that supplies
   * `onToggleExpanded` owns the fold; a caller that supplies neither gets the
   * local state this component always had, which is what keeps every existing
   * fixture in `MineListView`'s own tests working unchanged.
   */
  expanded?: boolean;
  /** Present makes the fold CONTROLLED — see `expanded`. */
  onToggleExpanded?: () => void;

}

/**
 * The fixed words this row needs that do not vary per row — see this file's
 * own docblock on why every one of these is, today, the untranslated key.
 */
export interface MineRowVocabulary {
  /** `app.select_task` — the picking box's own label, `list-row.blade.php:199-200`. */
  selectTask: string;
  unassigned: string;
  markComplete: string;
  markIncomplete: string;
  /** The twisty's and the sub-count chip's shared tooltip — `app.subtasks`. */
  subtasks: string;
  /** A child's own nested-count badge — `app.nested_subtasks`, a DIFFERENT key from the one above. */
  nestedSubtasks: string;
  /** `app.js.open_subtasks_tick`, count-taking — appended to the checkbox's own accessibility label. */
  openSubtasks?: (count: number) => string;
  repeats: string;
  milestone: string;
  approval: string;
  /**
   * The static section-pick chip's accessible-label PREFIX, and the editable
   * picker's own `aria-label` — `app.sections`, `list-row.blade.php:428` and
   * `:481` both.
   */
  sections: string;
  // ── Stage 2b — inline editing ───────────────────────────────────────────
  // ⚠️ EVERY ONE BELOW IS OPTIONAL, DELIBERATELY, UNLIKE EVERY FIELD ABOVE —
  // `MineListView.test.tsx`/`MineListView.window.test.tsx`/`WindowedMineList
  // .test.tsx` build a `MineRowVocabulary` fixture of their own and are
  // owned by other batches working this same page right now; making these
  // required would have broken three files this change has no business
  // touching. `ListHost.tsx` always supplies all eleven; a row only ever
  // reads one when `task.editing` is present on THAT row, so the `?? ''`
  // fallback at each read site is dead code on every real page, live only
  // for a fixture that predates stage 2b.
  /** `app.tasks` — the title input's own `aria-label`, exactly as odd as `list-row.blade.php:297` draws it: not the task's own name, the column's. */
  tasksField?: string;
  /** `app.priority` — the priority picker's `aria-label`. */
  priorityField?: string;
  priorityLow?: string;
  priorityMedium?: string;
  priorityHigh?: string;
  priorityUrgent?: string;
  /** `app.assignee` — the assignee picker's `aria-label`. */
  assigneeField?: string;
  collaborators?: string;
  addCollaborator?: string;
  /** `app.collaborators_need_space` — notice when a task is only in personal space and cannot have collaborators added. */
  collaboratorsNeedSpace?: string;
  /** `app.no_colleagues_in_space` — shown in the collaborator picker when the space has no colleagues available. */
  noColleaguesInSpace?: string;
  /** `app.due` — the due field's `aria-label` while it holds a date. */
  dueField?: string;
  /** `app.add_due_date` — the due field's `aria-label`/invitation while empty. */
  addDueDate?: string;
  /** `app.clear_date` — the clear button's `aria-label`. */
  clearDate?: string;
  /** `app.add_label_short` — the label menu's trigger `aria-label`. */
  addLabel?: string;
  /** `app.no_labels_in_space` — shown in the label menu when the space has no labels defined. */
  noLabelsInSpace?: string;
  /** `js.labels_board` — the label menu's board group heading. Drawn only when the reader also has personal labels. */
  labelsBoard?: string;
  /** `js.labels_mine` — the label menu's personal group heading. Drawn only when the row's board also offers labels. */
  labelsMine?: string;
  /** `js.assignee_search` — the assignee picker's own filter box, drawn only past `MineInlinePicker`'s `searchFrom`. */
  searchPeople?: string;
  /** `js.assignee_no_match` — what that picker says when the filter matches nobody. */
  noPeopleMatch?: string;
  /** `app.source_open` — the source link's own `aria-label`, `list-row.blade.php:300`'s. */
  sourceOpen?: string;
  // ── Stage 2b round 2 — the grip and the tools cluster ───────────────────
  /** `app.drag_hint` — the grip's own `title`, `list-row.blade.php:216`. Already in the `js` group; only its own field on this type is new. */
  dragHint?: string;
  /** `app.open_task_details` — the drawer-open button's own `aria-label`/`title`, `:516-517`. */
  openTaskDetails?: string;
  /** `app.row_menu` — the ⋯ button's own `aria-label`/`title`, `:531`. */
  rowMenu?: string;
  /**
   * `js.task_row_pending` ("Waiting to sync") — drawn as words beside a
   * {@link MineListRowCommon.pending} row, so the marker is read aloud and
   * seen by somebody who cannot tell a dashed outline from a solid one.
   * Absent draws the outline alone.
   */
  pending?: string;
}

export interface MineListRowProps {
  task: MineListRowTask;
  columns: MineColumn[];
  vocabulary: MineRowVocabulary;
  icon: (glyph: string) => React.ReactNode;
  /**
   * The source glyph as a real link — `list-row.blade.php:300`'s own
   * `<a class="tasks-source-link" target="_blank" rel="noopener noreferrer">`.
   * Tier A has no anchor and no `target`, so the ELEMENT crosses the same way
   * `icon` does; what Tier A owns is where it sits (beside the name, after the
   * title box) and whether there is one to draw.
   *
   * ⚠️ OPTIONAL — absent draws no glyph at all, which is what every fixture
   * that predates it gets. A row with a source and no renderer draws the name
   * alone, exactly as this page did before the paste path existed.
   */
  renderSourceLink?: (url: string) => React.ReactNode;
  /**
   * Whether the host's own pointer is coarse (`(pointer: coarse)`/`(hover:
   * none)`) — `MineSectionHead.tsx`'s own prop of the same name and the same
   * reason: a finger cannot hover, so the grip and the tools cluster below
   * (both hover-revealed on a fine pointer) have to be told to stay
   * permanently visible some other way. Tier A has no media query; this is
   * the host's answer to one, threaded down exactly like `icon`.
   */
  pointerIsCoarse?: boolean;
  /** Whether this row is the last row in its group/table, so menus flip upwards to prevent clipping. */
  isLastRow?: boolean;
  /** A popup in this row opened or closed, so parent wrapper can be raised in z-index. */
  onRaisedChange?: (raised: boolean) => void;
  /** `mineColumnWeight()`'s own `scale` — see that function's docblock. Absent is `1`, the identity. Must agree with `MineColumnHead`'s own, or the cells drift from the headings above them. */
  textScale?: number;
  testID?: string;
}

/**
 * Every glyph this row can hand its host's `icon()` — exported so a host that
 * draws them itself (the desktop's own map) can prove it covers the lot.
 */
export const MINE_ROW_GLYPHS = {
  done: 'fas fa-circle-check',
  milestone: 'fas fa-diamond',
  approval: 'fas fa-stamp',
  shared: 'fas fa-clone',
  twistyClosed: 'fas fa-chevron-right',
  twistyOpen: 'fas fa-chevron-down',
  subcount: 'fas fa-list-check',
  repeat: 'fas fa-rotate',
  blocked: 'fas fa-hourglass-half',
  parentBack: 'fas fa-chevron-left',
  nested: 'fas fa-turn-up',
  /** `.tasks-grip` — `list-row.blade.php:217`. */
  grip: 'fas fa-grip-vertical',
  /** `.tasks-open` — `:518`. */
  open: 'fas fa-up-right-and-down-left-from-center',
  /** `.tasks-rowmenu` — `:534`. */
  rowMenu: 'fas fa-ellipsis',
  /** `.tasks-section-pick` — `:479` for the editable control and `:428` for the static chip beside it. Distinct from `shared` (`fa-clone`) so a multi-homed row does not draw the same glyph twice. */
  section: 'fas fa-layer-group',
  /**
   * ⚠️ NOT FROM THE BLADE — a deliberate, disclosed approximation. `.tasks-
   * check:checked::after` (`app.css:602-627`) draws the tick as two CSS
   * borders rotated 45°, no glyph of any kind; Tier A's style system has no
   * pseudo-element and no proven `transform: rotate(...)` route (neither
   * `packages/ui/style.ts` nor `primitives.tsx` mentions `transform` at all,
   * refused or otherwise), so reproducing the exact CSS art risked an
   * untested style property for a cosmetic mark. This glyph is the stand-in.
   */
  checkTick: 'fas fa-check',
  /** Real, grepped classes — `list-row.blade.php:721`'s own `emptyIcon` argument to `date-field.blade.php`. */
  dueEmpty: 'far fa-calendar',
  /** `person-disc.blade.php:30`'s null branch. */
  assignNone: 'far fa-circle-user',
  clear: 'fas fa-xmark',
  /** `list-row.blade.php:300`'s own `<i class="fas fa-link">` inside the source anchor. */
  source: 'fas fa-link',
  info: 'fas fa-circle-info',
  /** The visibility cell — `list-row.blade.php:751-755`. */
  onlyMe: 'fas fa-lock',
  board: 'fas fa-users',
  workspace: 'fas fa-building',
  addCollaborator: 'fas fa-plus',
};
const GLYPH = MINE_ROW_GLYPHS;

/**
 * The focusable row's own id. The row is named by its title, and the tick,
 * the open button and the ⋯ are DESCRIBED by it — "Mark complete", then which
 * task — so a screen reader walking forty rows no longer hears forty
 * identical controls. A description, not a longer name: the names stay the
 * product's own words.
 */
function rowNameId(id: number): string {
  return `mine-row-name-${id}`;
}

function kindGlyph(kind: TaskKind): string | null {
  if (kind === 'milestone') return GLYPH.milestone;
  if (kind === 'approval') return GLYPH.approval;

  return null;
}

function kindLabel(kind: TaskKind, vocabulary: MineRowVocabulary): string | null {
  if (kind === 'milestone') return vocabulary.milestone;
  if (kind === 'approval') return vocabulary.approval;

  return null;
}

/**
 * The row's own DOM contract — the shared stage-2b table this file, batch
 * A's `rowDrag.ts` and batch E's `useMineRowMenu.ts` all agree on. Every key
 * but `taskRow`/`taskId`/`taskType`/`done`/`canEdit`/`depth` is OMITTED
 * (never written as `''`) when the fact behind it is `undefined` — see each
 * field's own docblock on `MineListRowTask` for what absence means there;
 * this function only restates it as dataSet keys, camelCase in and
 * `data-kebab-case` out (react-native-web's own translation, `dataSet={{
 * taskId: '7' }}` → `data-task-id="7"`).
 */
function taskRowDataSet(task: MineListRowCommon, localDone: boolean, defaultDepth = 0): Record<string, string> {
  const data: Record<string, string> = {
    taskRow: '',
    taskId: String(task.id),
    taskType: task.taskType ?? task.kind,
    done: localDone ? '1' : '0',
    canEdit: task.canEdit ? '1' : '0',
    // ⚠️ THE CALLER'S OWN FLOOR, because a sub-task row is depth 1 by being
    // one — `list-subtree.blade.php:110` writes `data-depth="{{ $depth }}"`
    // from the loop, never from a prop the row happens to carry.
    depth: String(task.depth ?? defaultDepth),
  };

  if (task.sortable !== undefined) data.mineSortable = task.sortable ? '1' : '0';
  if (task.canArrange !== undefined) data.canArrange = task.canArrange ? '1' : '0';
  if (task.spaceId !== undefined) data.spaceId = String(task.spaceId);
  if (task.tenantId !== undefined) data.tenantId = String(task.tenantId);
  if (task.sectionId !== undefined) data.sectionId = task.sectionId === null ? '' : String(task.sectionId);
  if (task.priorityValue !== undefined) data.priority = task.priorityValue;
  if (task.rank !== undefined) data.rank = String(task.rank);
  if (task.parentId !== undefined && task.parentId !== null) data.childOf = String(task.parentId);
  if (task.subtreeHeight !== undefined) data.subtreeHeight = String(task.subtreeHeight);

  return data;
}

/** How long the row-level flash paints before it clears — `app.css`'s own `tasks-row-flash-{ok,bad}` keyframes, both `1.1s`. */
const FLASH_MS = 1100;

/** A tooltip carrying words a cell may have cut short waits, so a pass over the list does not flash one per row. */
const TRUNCATED_TIP_DELAY = 500;

type FlashState = 'saved' | 'refused' | null;

/**
 * The row-level flash timer — one per row, restarted (never stacked) by
 * every save that settles, the same "reading `offsetWidth` restarts the
 * animation" bargain `list-inline.js:259-266`'s own `flash()` makes, done
 * here with a plain timer since `@piju/ui` has no CSS animation to restart.
 */
function useRowFlash(): { flash: FlashState; trigger: (ok: boolean) => void } {
  const [flash, setFlash] = useState<FlashState>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  function trigger(ok: boolean): void {
    clearTimeout(timer.current);
    setFlash(ok ? 'saved' : 'refused');
    timer.current = setTimeout(() => setFlash(null), FLASH_MS);
  }

  return { flash, trigger };
}

/** This row's own live edit state — `current`, this file's own top docblock. */
interface MineRowCurrent {
  title: string;
  priority: string;
  due: string;
  assignedTo: number | null;
  collaborators: MineCollaboratorShape[];
  sectionId: number | null;
  labelIds: number[];
  fields: Record<string, string>;
  /** `tasks.source_url` as this row now believes it — see `MineListRowCommon.sourceUrl`. */
  sourceUrl: string | null;
}

function seedCurrent(task: MineListRowCommon): MineRowCurrent {
  const editing = task.editing;

  return {
    title: task.title,
    priority: editing?.priorityValue ?? 'medium',
    due: editing?.dueValue ?? '',
    assignedTo: editing?.assignedTo ?? null,
    collaborators: task.collaborators ?? [],
    sectionId: editing?.sectionId ?? null,
    labelIds: editing?.labelIds ?? [],
    fields: Object.fromEntries((editing?.fields ?? []).map((field) => [String(field.fieldId), field.value])),
    sourceUrl: task.sourceUrl ?? null,
  };
}

/** `current` as one flat map of facts, a custom field being `field:<id>`. */
function flatFacts(current: MineRowCurrent): Record<string, unknown> {
  const { fields, ...rest } = current;

  return { ...rest, ...Object.fromEntries(Object.entries(fields).map(([id, value]) => [`field:${id}`, value])) };
}

/**
 * Everything a row needs to WRITE — one hook, used by the top-level row and by
 * a child row alike.
 *
 * ⚠️ ONE COPY, AND IT USED TO BE TWO. `MineListRow` and `MineListChildRow`
 * carried the identical five commit functions side by side, which is the exact
 * shape `list-row.blade.php` warns about where it draws its own cells twice
 * ("a fact added to one has to be added to the other"); every rule this fixer
 * round adds — the queued marker, the refusal sentence, the re-place after a
 * settled write, the pasted address — would have had to be written twice and
 * would have drifted at the first correction. `MineListCells` is already one
 * function for the same reason.
 */
interface MineRowEdits {
  current: MineRowCurrent;
  flash: FlashState;
  /** `list-inline.js:830`'s own `body.completed` — see `MineListRow`'s own comment beside the checkbox. */
  localDone: boolean;
  /**
   * Bumped ONLY when a refused (or abandoned) title save has to put the box
   * back — see `MineEditableText.resetToken`. A SUCCESSFUL save must not bump
   * it: the box already holds the right text, and remounting it there would
   * take the caret out of a field the reader is still standing in.
   */
  titleReset: number;
  /** Bumped when a pasted address was swapped for its page's name IN THE BOX — see `MineEditableText.adoptToken`. */
  titleAdopt: number;
  commitUpdate: (field: 'title' | 'priority' | 'due_date', key: 'title' | 'priority' | 'due', next: string) => void;
  commitAssign: (next: number | null) => void;
  commitAddCollaborator: (personId: number) => void;
  commitSection: (next: number | null) => void;
  commitLabels: (next: number[]) => void;
  commitField: (fieldId: number, next: string) => void;
  commitTitlePaste: (event: ClipboardEvent) => void;
  /** A day the shared schedule panel wrote itself — see the function's own docblock. */
  settleDue: (day: string) => void;
}

/** Which `TaskSort`/`TaskGrouping` fact each `/update` field is — `MineRowChange.fact`. */
const UPDATE_FACT: Record<'title' | 'priority' | 'due_date', string> = {
  title: 'title',
  priority: 'priority',
  due_date: 'due',
};

function useRowEdits(task: MineListRowCommon): MineRowEdits {
  const [localDone, setLocalDone] = useState(task.done);
  useEffect(() => setLocalDone(task.done), [task.done]);
  const [current, setCurrent] = useState<MineRowCurrent>(() => seedCurrent(task));
  const [titleReset, setTitleReset] = useState(0);
  const [titleAdopt, setTitleAdopt] = useState(0);

  // ⚠️ RE-SEEDED BY VALUE, FACT BY FACT, the way `localDone` above follows
  // `task.done`. A live redraw carrying a colleague's edit reaches `current`;
  // a parent render that repeats the OLD seed does nothing — `labelIds` is a
  // fresh array on every host render (`ListHost.tsx`'s `resolveEditing()`), so an
  // identity test here would revert a label set the reader has just saved
  // and the server has not yet echoed. Only the facts whose seed moved are
  // written; a field is one fact per field id for the same reason.
  //
  // ⚠️ AND NEVER OVER THE READER'S OWN LATER SAVE. A redraw's query can run
  // between two of the reader's saves (title A → B → C, the redraw carries B):
  // the props move, and by value alone B would win over C. So a fact with a
  // write in flight is not re-seeded at all, and a fact the reader has saved
  // remembers every value saved since the props last confirmed one — a redraw
  // carrying an EARLIER of those is stale and ignored; the latest confirms;
  // anything else is somebody else's edit and wins.
  // ponytail: a colleague who sets the fact to one of the reader's own
  // unconfirmed earlier values is read as stale until the fact moves again.
  const seed = seedCurrent(task);
  const seedKey = JSON.stringify(seed);
  const seeded = useRef(seed);
  /** Writes in flight, per fact (`title`, `labelIds`, `field:7`, …). */
  const pending = useRef(new Map<string, number>());
  /** Values the reader has saved, per fact, since the props last confirmed one — JSON, oldest first. */
  const saved = useRef(new Map<string, string[]>());

  useEffect(() => {
    const now = flatFacts(seed);
    const was = flatFacts(seeded.current);

    seeded.current = seed;

    const take = Object.keys(now).filter((fact) => {
      const value = JSON.stringify(now[fact]);

      if (value === JSON.stringify(was[fact]) || (pending.current.get(fact) ?? 0) > 0) return false;

      const mine = saved.current.get(fact);

      if (mine !== undefined && value !== mine[mine.length - 1] && mine.includes(value)) return false;

      saved.current.delete(fact);

      return true;
    });

    if (take.length === 0) return;

    setCurrent((cur) => {
      const next: MineRowCurrent = { ...cur, fields: { ...cur.fields } };

      for (const fact of take) {
        if (fact.startsWith('field:')) next.fields[fact.slice(6)] = now[fact] as string;
        else (next as unknown as Record<string, unknown>)[fact] = now[fact];
      }

      return next;
    });
  }, [seedKey]);

  /** Runs one write for `fact`, which is not re-seeded until it settles. */
  function inFlight<T>(fact: string, write: Promise<T>): Promise<T> {
    pending.current.set(fact, (pending.current.get(fact) ?? 0) + 1);

    return write.finally(() => pending.current.set(fact, (pending.current.get(fact) ?? 1) - 1));
  }

  /** `fact` now holds `value` on the server, by the reader's own hand. */
  function landed(fact: string, value: unknown): void {
    saved.current.set(fact, [...(saved.current.get(fact) ?? []), JSON.stringify(value)]);
  }

  const { flash, trigger: triggerFlash } = useRowFlash();

  /**
   * What every settled write does with its answer, in one place — the green
   * flash, the dashed marker a HELD write earns, and the sentence a refusal
   * owes the reader (`list-inline.js:730-739`'s own `refuse()`, whose
   * `warn()` this port had dropped).
   *
   * @returns whether the write landed, so a caller can do its own extra work.
   */
  function settle(editing: MineRowEditing, result: MineRowEditResult, revert: () => void): boolean {
    if (!result.ok) {
      revert();
      triggerFlash(false);
      editing.onRefused(result.error ?? null);

      return false;
    }

    triggerFlash(true);

    // ⚠️ AFTER THE GREEN FLASH, NEVER INSTEAD OF IT — `list-inline.js:914-924`
    // flashes unconditionally and the marker is what ADDS the second fact:
    // saved, and not yet off this machine.
    if (result.queued === true) editing.onQueued();

    return true;
  }

  function commitUpdate(field: 'title' | 'priority' | 'due_date', key: 'title' | 'priority' | 'due', next: string): void {
    const editing = task.editing;

    if (editing === undefined) return;

    const base = current[key];

    if (next === base) return;

    setCurrent((was) => ({ ...was, [key]: next }));
    void inFlight(key, editing.write.onUpdate(field, next, base)).then((result) => {
      const ok = settle(editing, result, () => {
        setCurrent((was) => ({ ...was, [key]: base }));

        if (key === 'title') setTitleReset((count) => count + 1);
      });

      // ⚠️ LAST, exactly as `list-inline.js:926-931` puts `resort()` last:
      // "The row has finished saying what it now is — the flash, and the words
      // under the date — before it is moved, so the mark the reader follows is
      // already on it."
      if (!ok) return;

      landed(key, next);
      editing.onSaved({ fact: UPDATE_FACT[field] });
    });
  }

  /**
   * A day that has ALREADY been written, by something that is not this row —
   * the product's own schedule panel, which posts to `/items/{id}/schedule`
   * itself. `schedule-cell.js:352-372`'s own three acts, said here:
   * `writeBack(box, day)` (this row's `current`), `inline.flash(row, true)`
   * (the green flash every other commit here earns) and `inline.resort(row)`
   * (`onSaved`, which is what asks the server for the order again when the
   * list is sorted or grouped by the date).
   *
   * ⚠️ NO WRITE, NO BASE AND NO REVERT. The save has landed by the time this
   * is called: there is nothing to send, nothing to roll back and no refusal
   * to report. The two paths meet only here, which is why the ✕ can keep going
   * through `commitUpdate` — see `MineDatePanelCellOptions`.
   *
   * ⚠️ AND IT FLASHES EVEN WHERE THE DAY DID NOT MOVE, exactly as the vanilla
   * does: a panel that changed only the hour, the reminder or the repeat rule
   * still saved something, and a row that stayed silent would say it had not.
   */
  function settleDue(day: string): void {
    const editing = task.editing;

    if (editing === undefined) return;

    setCurrent((was) => (was.due === day ? was : { ...was, due: day }));
    landed('due', day);
    triggerFlash(true);
    editing.onSaved({ fact: 'due' });
  }

  function commitAssign(next: number | null): void {
    const editing = task.editing;

    if (editing === undefined) return;

    const base = current.assignedTo;

    if (next === base) return;

    setCurrent((was) => ({ ...was, assignedTo: next }));
    void inFlight('assignedTo', editing.write.onAssign(next)).then((result) => {
      if (settle(editing, result, () => setCurrent((was) => ({ ...was, assignedTo: base })))) {
        landed('assignedTo', next);
        editing.onSaved({ fact: 'assignee' });
      }
    });
  }

  function commitAddCollaborator(personId: number): void {
    const editing = task.editing;

    if (editing === undefined) return;

    if (current.collaborators.some((c) => c.id === personId)) return;

    const base = current.collaborators;
    const option = editing.collaboratorOptions?.find((opt) => opt.value === String(personId));
    const added: MineCollaboratorShape = {
      id: personId,
      name: option?.label ?? '',
      avatar: {
        initials: option?.initials ?? '',
        avatar: option?.avatarUrl ?? null,
      },
    };

    setCurrent((was) => ({ ...was, collaborators: [...was.collaborators, added] }));
    const write = editing.write.onAddCollaborator?.(personId);

    void (write && inFlight('collaborators', write).then((result) => {
      if (result && settle(editing, result, () => setCurrent((was) => ({ ...was, collaborators: base })))) {
        landed('collaborators', [...base, added]);
        editing.onSaved({ fact: 'assignee' });
      }
    }));
  }

  function commitSection(next: number | null): void {
    const editing = task.editing;

    if (editing === undefined) return;

    const base = current.sectionId;

    if (next === base) return;

    const wasDone = localDone;

    setCurrent((was) => ({ ...was, sectionId: next }));
    void inFlight('sectionId', editing.write.onMove(next)).then((result) => {
      if (!settle(editing, result, () => setCurrent((was) => ({ ...was, sectionId: base })))) return;

      landed('sectionId', next);

      // ⚠️ EITHER DIRECTION — a done section completes the task and a live
      // one undoes it, `list-row.blade.php:473`'s own rule.
      setLocalDone(result.completed);

      // ⚠️ AND `list-inline.js:807-840`'s SECOND TEST TRAVELS WITH IT. The
      // `||` catches the reverse move, where the row is still drawn done and
      // the answer says it is not — Tier B turns this into a redraw or a
      // plain flash, which is the branch this port had neither half of.
      editing.onSaved({ fact: 'section', completionMoved: result.completed || wasDone });
    });
  }

  function commitLabels(next: number[]): void {
    const editing = task.editing;

    if (editing === undefined) return;

    const base = current.labelIds;

    setCurrent((was) => ({ ...was, labelIds: next }));
    void inFlight('labelIds', editing.write.onLabels(next)).then((result) => {
      if (settle(editing, result, () => setCurrent((was) => ({ ...was, labelIds: base })))) {
        landed('labelIds', next);
        editing.onSaved({ fact: 'label' });
      }
    });
  }

  function commitField(fieldId: number, next: string): void {
    const editing = task.editing;

    if (editing === undefined) return;

    const key = String(fieldId);
    const base = current.fields[key] ?? '';

    if (next === base) return;

    setCurrent((was) => ({ ...was, fields: { ...was.fields, [key]: next } }));
    void inFlight(`field:${key}`, editing.write.onField(fieldId, next)).then((result) => {
      const ok = settle(editing, result, () =>
        setCurrent((was) => ({ ...was, fields: { ...was.fields, [key]: base } }))
      );

      if (!ok) return;

      // ⚠️ THE NORMALISED ANSWER, WRITTEN BACK — `list-fields.js:263-272`'s
      // own "1,5" → "1.5" rewrite; `result.value` is the endpoint's own
      // reply for THIS field when present, the typed value otherwise.
      setCurrent((was) => ({ ...was, fields: { ...was.fields, [key]: result.value ?? next } }));
      landed(`field:${key}`, result.value ?? next);
      editing.onSaved({ fact: `field.${fieldId}` });
    });
  }

  function commitTitlePaste(event: ClipboardEvent): void {
    const editing = task.editing;

    if (editing === undefined) return;

    const base = current.title;

    void inFlight('title', editing.onTitlePaste(event, base)).then((result) => {
      // Not an address at all, or the reader typed over it while the lookup
      // was in flight — `list-inline.js:995-997` writes nothing either way,
      // and neither does this: no flash, no revert, no re-place.
      if (result === null) return;

      if (!result.ok) {
        // Tier B has already put the BOX back (it holds the element); this
        // half is the row's own state, the red flash and the sentence.
        setCurrent((was) => ({ ...was, title: base }));
        setTitleReset((count) => count + 1);
        triggerFlash(false);
        editing.onRefused(result.error ?? null);

        return;
      }

      // ⚠️ NO `titleReset` BUMP. The box already holds `result.title` —
      // `TasksLinkTitle.handlePaste` wrote it there and put the caret after
      // it — so remounting would take the caret away from a reader who is
      // very likely still standing in the field.
      setCurrent((was) => ({ ...was, title: result.title, sourceUrl: result.sourceUrl }));
      landed('title', result.title);
      landed('sourceUrl', result.sourceUrl);
      setTitleAdopt((count) => count + 1);
      triggerFlash(true);
      editing.onSaved({ fact: 'title' });
    });
  }

  return {
    current,
    flash,
    localDone,
    titleReset,
    titleAdopt,
    commitUpdate,
    commitAssign,
    commitAddCollaborator,
    commitSection,
    commitLabels,
    commitField,
    commitTitlePaste,
    settleDue,
  };
}

/**
 * A single-line text control that commits on blur — the Tier A twin of
 * every `[data-inline]`/`[data-field-id]` text input `list-inline.js`'s
 * `change` listener and `list-fields.js`'s own both save.
 *
 * ⚠️ REMOUNTED, NOT CONTROLLED, WHICH IS HOW A NEW VALUE IS SHOWN AT ALL.
 * `@piju/ui`'s `TextInput` is deliberately uncontrolled (no `value` prop —
 * see its own docblock), so the one portable way to put a value the reader
 * did not type into the box is to remount it with a new `defaultValue`. A
 * `value` that moves while the box is NOT focused (a refusal's revert, a
 * normalised field answer, a colleague's edit on a live redraw) remounts it.
 *
 * ⚠️ A FOCUSED BOX IS NEVER OVERWRITTEN. `value` can move under the caret —
 * a live redraw carrying a colleague's edit. With unsaved typing the reader's
 * text wins and the blur saves it; with none, `typed` follows and the box is
 * redrawn on blur, so a blur never writes the old text back over the new.
 *
 * ⚠️ EXCEPT WHERE THE ROW SAYS THE BOX ALREADY HOLDS IT — `adoptToken`, the
 * title's only. A pasted address is swapped for the page's name IN THE BOX, by
 * `TasksLinkTitle.handlePaste`, with the caret still in the field and no
 * `input` event, so `typed` still holds the raw address; the token adopts
 * `value` without a remount, or the blur would commit the address over the
 * name the server had already accepted. `resetToken` (a refusal the row has
 * to put back, title only) remounts AND adopts.
 */
function MineEditableText(props: {
  value: string;
  onCommit: (next: string) => void;
  accessibilityLabel: string;
  placeholder?: string;
  maxLength?: number;
  inputMode?: 'text' | 'numeric' | 'decimal';
  /** Bumped to force the box back to `value` — see this function's own docblock. */
  resetToken?: number;
  /** Bumped when the box already holds `value` — see this function's own docblock. */
  adoptToken?: number;
  onPaste?: (event: ClipboardEvent) => void;
  /**
   * `field-sizing: content` — `app.css:5854-5883`'s own idiom, `@piju/ui`'s
   * route to it (`packages/ui/primitives.tsx:823-844`; that docblock's own
   * warning: "IT DOES NOT CAP THE WIDTH" — pair it with a `maxWidth`/
   * `flexShrink` in the caller's own style when the text can run long, which
   * every caller of this function already does via `styles.editableTitle`/
   * `styles.editableField`). Absent (every custom-field caller but the title
   * itself) keeps the pre-existing, uncapped `<input>` shape.
   */
  sizesToContent?: boolean;
  /**
   * The task's title: read-only until F2 (or a host's double-click, which
   * the hosts deliver as F2 on this field), so a single click falls through
   * to the hosts' open-the-task listener. Enter at rest opens, Escape while
   * renaming cancels, Enter or blur commits.
   */
  renameOnRequest?: boolean;
  /** Enter on the field at rest — `renameOnRequest` only. */
  onOpen?: () => void;
  style?: StyleProp;
  testID?: string;
}): React.ReactElement {
  const tokens = useTokens();
  const styles = rowStyles(tokens);
  const [typed, setTyped] = useState(props.value);
  const [renaming, setRenaming] = useState(false);
  const editable = props.renameOnRequest !== true || renaming;
  const field = useRef<React.ElementRef<typeof TextInput>>(null);
  /** Escape cancelled the rename: a blur from the dropped node commits nothing, and the new one takes focus. */
  const cancelled = useRef(false);
  // `.tasks-inline`/`.tasks-inline-title`'s own hover-OR-focus underline
  // (`app.css:5817-5840`) — see `styles.inlineUnderline`'s own comment on why
  // this is FOCUS ONLY: `TextInputProps` does not extend `ViewProps`
  // (`packages/ui/primitives.tsx:726` vs `:266`/`:684`), so a `TextInput` has
  // no `onPointerEnter`/`onPointerLeave` to ask for hover with, and wrapping
  // one in a `View` to gain it would fight `sizesToContent`'s own
  // content-driven width — the wrapper would need the content-sizing route
  // instead, and `View` carries none. The ROW's own hover (`styles.row`) sits
  // on a `View` already and has no such conflict.
  const [focused, setFocused] = useState(false);
  const [mount, setMount] = useState(0);
  /** The value the box was last given; `typed` differing from it is unsaved typing. */
  const given = useRef(props.value);
  /** `value` moved under a focused box with no typing — redraw it on blur. */
  const stale = useRef(false);

  useEffect(() => {
    if (focused && typed !== given.current) return;

    given.current = props.value;
    setTyped(props.value);

    if (focused) stale.current = true;
    else if (props.value !== typed) setMount((count) => count + 1);
    // Keyed on `value` alone: `focused` and `typed` are read, not followed.
  }, [props.value]);

  // ⚠️ LAYOUT, NOT PASSIVE: the row's flash commits with the token, and a
  // blur landing before a passive flush would still hold the raw address in
  // `typed` and commit it over the adopted name.
  useLayoutEffect(() => {
    given.current = props.value;
    setTyped(props.value);
  }, [props.resetToken, props.adoptToken]);

  // A remount drops the focused node with no blur, so nothing else would
  // clear `focused` — and a stuck one would keep every later value out.
  const key = `${props.resetToken ?? ''}:${mount}`;

  useEffect(() => {
    setFocused(false);
    stale.current = false;
    if (cancelled.current) (field.current as unknown as { focus?: () => void } | null)?.focus?.();
  }, [key]);

  // Focus and select once the field has dropped `readonly` — duck-typed, a
  // native field has `focus` and no `select`.
  useEffect(() => {
    if (!renaming) return;
    const node = field.current as unknown as { focus?: () => void; select?: () => void } | null;
    node?.focus?.();
    node?.select?.();
  }, [renaming]);

  return (
    <TextInput
      key={key}
      ref={field}
      defaultValue={props.value}
      onChangeText={setTyped}
      onFocus={() => {
        cancelled.current = false;
        setFocused(true);
      }}
      editable={props.renameOnRequest === true ? editable : undefined}
      onKeyDown={props.renameOnRequest !== true ? undefined : (event) => {
        if (!editable) {
          if (event.key === 'F2') {
            event.preventDefault();
            setRenaming(true);
          } else if (event.key === 'Enter') {
            event.preventDefault();
            props.onOpen?.();
          }
          return;
        }
        if (event.key !== 'Escape') return;
        // Cancel: put the box back and remount it, which drops it with no blur — so nothing commits.
        event.preventDefault();
        cancelled.current = true;
        given.current = props.value;
        setTyped(props.value);
        setRenaming(false);
        setMount((count) => count + 1);
      }}
      onBlur={() => {
        setFocused(false);
        setRenaming(false);
        if (cancelled.current) return;

        // Typed back to what the box started from: no change of the
        // reader's, so nothing is saved and a value that moved meanwhile
        // (a colleague's) is what the box now shows.
        if (typed !== given.current) props.onCommit(typed);
        else if (typed !== props.value) {
          given.current = props.value;
          setTyped(props.value);
          stale.current = true;
        }

        if (stale.current) {
          stale.current = false;
          setMount((count) => count + 1);
        }
      }}
      // Read-only at rest: a paste there must not rewrite and save the title.
      onPaste={editable ? props.onPaste : undefined}
      accessibilityLabel={props.accessibilityLabel}
      placeholder={props.placeholder}
      placeholderTextColor={tokens.faint}
      maxLength={props.maxLength}
      inputMode={props.inputMode}
      sizesToContent={props.sizesToContent}
      // ⚠️ THE MARK THE STYLESHEET NEEDS, AND IT CARRIES TWO RULES.
      // `app.css`'s tail keys `:hover` on it — the half of
      // `.tasks-inline`'s underline this tier cannot answer, per the note
      // above — and an `@supports not (field-sizing: content)` fallback to
      // `width: 100%`, which is what Blade's own `@supports` block leaves
      // behind (`app.css:5866-5883`) and which an inline `field-sizing`
      // cannot carry with it. Both found by review, 2026-09-10.
      dataSet={props.renameOnRequest === true
        ? { mineInline: '', mineTitle: '', tip: editable ? '' : props.value, tipDelay: TRUNCATED_TIP_DELAY }
        : { mineInline: '' }}
      style={[props.style, styles.inlineUnderline, focused && editable && styles.inlineUnderlineActive]}
      testID={props.testID}
    />
  );
}

/**
 * A board's own checkbox field — `field-cell.blade.php:71-75`'s
 * `<input type="checkbox">`, which Tier A cannot draw
 * (`TierAStaysPortableTest` refuses a literal `<input>`). Same visual
 * language as the row's own completion mark below, at a size that fits a
 * cell rather than the name column.
 */
function MineFieldCheckbox(props: {
  checked: boolean;
  onToggle: () => void;
  accessibilityLabel: string;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}): React.ReactElement {
  const tokens = useTokens();
  const styles = StyleSheet.create({
    box: {
      width: 16,
      height: 16,
      borderRadius: 3,
      borderWidth: 1.5,
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    boxChecked: {
      borderColor: tokens.forest,
      backgroundColor: tokens.forest,
    },
    tick: {
      fontFamily: tokens['font-sans'],
      fontSize: 8,
      color: tokens.surface,
    },
  });

  return (
    <Pressable
      role="checkbox"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={{ checked: props.checked }}
      onPress={props.onToggle}
      style={[styles.box, props.checked && styles.boxChecked]}
      testID={props.testID}
    >
      {props.checked && <Text style={styles.tick}>{props.icon(GLYPH.checkTick)}</Text>}
    </Pressable>
  );
}

export function MineListRow(props: MineListRowProps): React.ReactElement {
  const tokens = useTokens();
  const { task } = props;
  /**
   * ⚠️ THE FOLD IS THE HOST'S NOW, WHEREVER THE HOST SAYS SO — see
   * `MineListRowTask.expanded`. This local state is the FALLBACK for a caller
   * that passes no `onToggleExpanded`, not the working path: `ListHost.tsx`
   * seeds the open set from `sessionStorage` under Blade's own key and passes
   * both, so a branch survives the window unmounting the row it is under.
   */
  const [localExpanded, setLocalExpanded] = useState(false);
  const controlled = task.onToggleExpanded !== undefined;
  const expanded = controlled ? task.expanded === true : localExpanded;
  const edits = useRowEdits(task);
  const { current, flash, localDone } = edits;
  // `list-row.blade.php:48` — see this file's own docblock on `canEdit`.
  const hasCheck = task.canEdit && task.kind !== 'approval';
  const showOpenSubtasks = !localDone && (task.openSubtasks ?? 0) > 0;
  const openSubtasksWords = showOpenSubtasks ? props.vocabulary.openSubtasks?.(task.openSubtasks ?? 0) : undefined;
  const checkTone = priorityTick(tokens, task.editing ? current.priority : task.priorityValue);

  const styles = rowStyles(tokens, props.textScale ?? 1);
  const pickerPlacement = props.isLastRow ? 'top' : 'bottom';
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}-${task.id}`);

  // ── Stage 2b round 2 — the row's own hover/focus, and what it reveals ───
  // `app.css:857`'s row wash and `:5164-5169`'s focus ring; `MineSectionHead
  // .tsx:629-651`'s `revealTools`/`pointerIsCoarse` shape is the pattern
  // copied here (see this file's own comment beside `styles.tools` below for
  // the one place it had to diverge).
  //
  // ⚠️ `onPointerEnter`/`onPointerLeave` ARE ZERO-ARGUMENT HERE, NOT BECAUSE
  // THIS FILE CHOSE THAT BUT BECAUSE `@piju/ui`'s `View` DOES —
  // `packages/ui/primitives.tsx:177-178`: "no SyntheticEvent crosses into
  // Tier A", the same rule `Pressable.onPress` follows. `MineDateCell.tsx`'s
  // own `if (event.pointerType === 'touch') return` (cited by this round's
  // own brief) is Tier B, on a raw DOM `<span>`; there is no Tier A
  // equivalent to reach for. In practice this costs little: `pointerIsCoarse`
  // below is what actually keeps the grip and the tools cluster visible on a
  // touch screen (see `revealed`), regardless of what `hovered` does: the one
  // thing a stray touch-fired `pointerenter` could do here is flash
  // `rowHover`'s background for a moment, a disclosed, cosmetic-only gap.
  const [hovered, setHovered] = useState(false);
  // Focus, ANSWERED LOCALLY rather than asked of a prop — `MineSectionHead
  // .tsx`'s own `toolsFocused`, for the identical reason: an interactive
  // control staying invisible to a sighted keyboard user who has tabbed onto
  // it would be a real regression, and Tier A has no `:focus-within`. Set by
  // the tools cluster's own buttons below (`onToolsFocus`/`onToolsBlur`).
  const [toolsFocused, setToolsFocused] = useState(false);
  // The moved section picker's own open panel — a THIRD, independent boolean
  // rather than sharing `toolsFocused`'s setters: `MineSectionHead.tsx` keeps
  // `toolsFocused`/`menuOpen` apart for the same reason (this file's own
  // `openPanels` counter, a few lines up, exists for the identical hazard —
  // two sources feeding one flag can stomp on each other's `false`).
  const [sectionPickOpen, setSectionPickOpen] = useState(false);
  // `.tasks-twisty:hover, :focus-visible` (app.css:8345-8346) — self-only; a
  // Tier A `Text`'s `color` cannot inherit from a hovered ancestor.
  const [twistyHovered, setTwistyHovered] = useState(false);
  const pointerIsCoarse = props.pointerIsCoarse === true;
  const revealed = hovered || toolsFocused || sectionPickOpen || pointerIsCoarse;
  // `.tasks-row-tools` itself. Blade's own span is UNGATED (`list-row.blade
  // .php:451`); what varies is what is INSIDE it, and each of the three asks
  // its own question — the picker `$canEdit` (it used to also ask
  // `$ownsPickers`; see `MineRowEditing.sectionOptions` for why that half
  // went), the other two nothing at all. So this is "is there anything to put
  // in it", which is the same test, said from this side.
  const hasTools =
    // ⚠️ NOTHING IN BULK MODE — `app.css:12081-12090` hides `.tasks-row-tools`
    // and the section fact under `.tasks-list.is-selecting`, for the reason
    // the checkbox itself replaces the grip and the tick there: "Three
    // controls down the left of every name… is a cell nobody reads at a
    // glance." Found by review, 2026-09-10.
    task.selecting !== true &&
    (task.editing !== undefined || task.onOpenTask !== undefined || task.onRowMenu !== undefined);

  function onToolsFocus(): void {
    setToolsFocused(true);
  }

  function onToolsBlur(): void {
    setToolsFocused(false);
  }

  function toggleExpanded(): void {
    if (task.onToggleExpanded !== undefined) {
      task.onToggleExpanded();

      return;
    }

    setLocalExpanded((was) => !was);
  }

  // ⚠️ A COUNTER, NOT A BOOLEAN. A row can hold several popups (priority,
  // assignee, section, a select field, labels) and they are independent, so
  // one closing while another is open must not drop the row back down.
  const [openPanels, setOpenPanels] = React.useState(0);
  const openPanelsRef = React.useRef(0);
  openPanelsRef.current = openPanels;
  const onRaisedChangeRef = React.useRef(props.onRaisedChange);
  onRaisedChangeRef.current = props.onRaisedChange;

  const onPanelOpen = React.useCallback((open: boolean): void => {
    setOpenPanels((count) => Math.max(0, count + (open ? 1 : -1)));
    onRaisedChangeRef.current?.(open);
  }, []);

  React.useEffect(() => {
    return () => {
      if (openPanelsRef.current > 0) {
        onRaisedChangeRef.current?.(false);
      }
    };
  }, []);

  return (
    <View testID={props.testID === undefined ? undefined : `${props.testID}-${task.id}`}>
      <View
        style={[
          styles.row,
          openPanels > 0 && styles.rowRaised,
          flash === 'saved' && styles.flashSaved,
          flash === 'refused' && styles.flashRefused,
          task.pending === true && !!props.vocabulary.pending && styles.pending,
          hovered && styles.rowHover,
          toolsFocused && styles.rowFocused,
          task.picked === true && styles.rowPicked,
        ]}
        dataSet={taskRowDataSet(task, localDone)}
        id={rowNameId(task.id)}
        accessibilityLabel={current.title}
        // ⚠️ ON THIS NODE AND NOT ON THE WRAPPER ABOVE IT, which is where it
        // was for one round. `list-row.blade.php:181` puts `tabindex="0"` on
        // the `<tr>` that also carries `data-task-id`, and both readers of the
        // focus need that pairing: `list-dnd.js:2302-2337` fires `Alt`+↑/↓ off
        // it, and `task-drawer.js:14935` answers Enter with
        // `node.closest(OPENABLE)` — an ANCESTOR walk, so a stop on the
        // wrapper (whose `data-task-row` descendant is BELOW it) opened
        // nothing and let Space scroll the list instead. Found by review,
        // 2026-09-10.
        tabIndex={0}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        testID={part('row')}
      >
        <View dataSet={{ mineTaskNameCell: '', mineListColumn: 'title' }} style={[styles.mainCell, task.picked === true && styles.mainCellPicked]}>
          {/* ⚠️ IN SELECTION MODE THE TICK IS THE ONLY CONTROL HERE — see this
              file's own `selecting` prop for `list-row.blade.php:189-195`'s
              reasoning. Blade hides the other two with CSS on
              `.tasks-list.is-selecting`; drawing one or the other says the
              same thing without a class this tier can carry. */}
          {task.selecting === true ? (
            <Pressable
              role="checkbox"
              accessibilityState={{ checked: task.picked === true, disabled: task.disabled === true }}
              disabled={task.disabled === true}
              accessibilityLabel={props.vocabulary.selectTask}
              aria-describedby={rowNameId(task.id)}
              onPress={() => task.onPick?.(task.id)}
              style={[styles.selectBox, task.picked === true && styles.selectBoxChecked]}
              testID={part('select')}
            >
              {task.picked === true && <Text style={styles.checkboxTick}>{props.icon(GLYPH.checkTick)}</Text>}
            </Pressable>
          ) : task.canArrange === true && task.editing !== undefined && task.sortable !== false ? (
            /* ⚠️ REVISED, STAGE 2B ROUND 2 — THE REAL HANDLE, NOT THE GAP.
               `list-row.blade.php:215-235`'s own gate: `$canEdit &&
               $ownsPickers && $sortable`. `MineSectionHead.tsx:629-651` is
               the shipped pattern this copies — `aria-hidden` (the drag
               itself is the mouse's and the finger's, `TaskRow.tsx`'s
               sub-task grip says the same about the same pair), same 17.6px
               gutter as the gap it replaces so nothing shifts when the two
               swap, and `dataSet={{ mineGrip: '' }}` — `rowDrag.ts`'s own
               `handleSelector`, per the shared stage-2b contract. */
            <View
              style={[styles.grip, pointerIsCoarse ? styles.gripCoarse : !revealed && styles.gripHidden]}
              dataSet={{ mineGrip: '' }}
              aria-hidden
              testID={part('grip')}
            >
              <Text style={styles.gripGlyph} title={props.vocabulary.dragHint}>
                {props.icon(GLYPH.grip)}
              </Text>
            </View>
          ) : (
            /* `list-row.blade.php:233`'s grip gutter — the gap for a row this
               reader may not arrange, or may not edit at all. NEVER spelled
               so it could be mistaken for the real handle class — see that
               file's own warning. */
            <View style={styles.gripGap} testID={part('grip-gap')} />
          )}

          {/* `:254`'s twisty — drawn on every row, childless included, so
              the completion boxes and titles stay aligned. Expanding costs no
              request (the children are already on the wire); WHERE the open
              set is kept is the host's, under `list-inline.js`'s own
              `sessionStorage` key — see `MineListRowTask.expanded`. */}
          {task.children.length > 0 ? (
            <Pressable
              style={[styles.twisty, twistyHovered && styles.twistyHover]}
              onPress={toggleExpanded}
              onHoverIn={() => setTwistyHovered(true)}
              onHoverOut={() => setTwistyHovered(false)}
              accessibilityState={{ expanded }}
              accessibilityLabel={props.vocabulary.subtasks}
              title={props.vocabulary.subtasks}
              testID={part('twisty')}
            >
              <Text style={[styles.twistyGlyph, twistyHovered && styles.twistyGlyphHover]}>
                {props.icon(expanded ? GLYPH.twistyOpen : GLYPH.twistyClosed)}
              </Text>
            </Pressable>
          ) : (
            <View style={styles.twisty} testID={part('twisty-empty')} />
          )}

          {/* Completion uses the host's shared completion command. */}
          {task.selecting === true ? null : hasCheck ? (
            <Pressable
              role="checkbox"
              accessibilityState={{ checked: localDone, disabled: task.disabled === true }}
              disabled={task.disabled === true}
              dataSet={{ complete: String(task.id) }}
              onPress={() => task.onToggleDone?.(task.id)}
              style={[styles.checkbox, localDone ? styles.checkboxChecked : checkTone]}
              accessibilityLabel={
                openSubtasksWords ? `${props.vocabulary.markComplete}, ${openSubtasksWords}` : localDone ? props.vocabulary.markIncomplete : props.vocabulary.markComplete
              }
              aria-describedby={rowNameId(task.id)}
              testID={part('checkbox')}
            >
              {localDone && <Text style={styles.checkboxTick}>{props.icon(GLYPH.checkTick)}</Text>}
              {showOpenSubtasks && <Text style={[styles.checkboxGlyph, checkTone && { color: checkTone.borderColor }]}>{props.icon(SUBTASK_TICK_GLYPH)}</Text>}
            </Pressable>
          ) : (
            localDone && (
              <Text style={styles.doneGlyph} accessibilityLabel={props.vocabulary.markIncomplete} title={props.vocabulary.markIncomplete}>
                {props.icon(GLYPH.done)}
              </Text>
            )
          )}


          <View style={styles.titleLine}>
            {/* ⚠️ REVISED, STAGE 2B ROUND 2 — TWO COLOURS, NOT ONE. `app.css:
                12746-12747`: milestone is `--gold`, approval is
                `--accent-deep`; both used to share `styles.kindGlyph` outright
                (accent-deep), so a milestone diamond drew the approval's own
                colour by coincidence of one shared style object. */}
            {kindGlyph(task.kind) !== null && (
              <Text
                style={[styles.kindGlyph, task.kind === 'milestone' && styles.kindGlyphMilestone]}
                accessibilityLabel={kindLabel(task.kind, props.vocabulary) ?? undefined}
              >
                {props.icon(kindGlyph(task.kind) as string)}
              </Text>
            )}

            {/* Title — `list-inline.js:679-938`'s own `change` branch,
                commit-on-blur. A click opens the task; double-click or F2
                renames (owner, 2026-10-12) — see `renameOnRequest`. Read-only rows
                (`task.editing === undefined`) draw the identical `<Text>`
                stage 1 always has. */}
            {task.editing === undefined ? (
              <Text style={[styles.title, localDone && styles.titleDone]} numberOfLines={1} dataSet={{ tip: task.title, tipDelay: TRUNCATED_TIP_DELAY }} testID={part('title')}>
                {task.title}
              </Text>
            ) : (
              <MineEditableText
                value={current.title}
                resetToken={edits.titleReset}
                adoptToken={edits.titleAdopt}
                onCommit={(next) => edits.commitUpdate('title', 'title', next)}
                onPaste={edits.commitTitlePaste}
                accessibilityLabel={props.vocabulary.tasksField ?? ''}
                maxLength={255}
                renameOnRequest
                onOpen={task.onOpenTask === undefined ? undefined : () => task.onOpenTask?.(task.id)}
                // `field-sizing: content` — see this file's own docblock on
                // `styles.editableTitle`/`styles.titleLine` for why the LINE
                // still grows and the BOX no longer does.
                sizesToContent
                style={[styles.title, styles.editableTitle, localDone && styles.titleDone]}
                testID={part('title')}
              />
            )}

            {/* Shared-board badge — AFTER the name, `fa-clone` (not the
                section picker's `fa-layer-group`). Tooltip via
                `data-tip`, never the browser's `title`. */}
            {(task.boardCount ?? 1) > 1 && (
              <Text
                style={styles.sharedGlyph}
                accessibilityLabel={task.sharedTooltip ?? undefined}
                dataSet={{ tip: task.sharedTooltip ?? '' }}
                testID={part('shared')}
              >
                {props.icon(GLYPH.shared)}
              </Text>
            )}

            {/* Source link — drawn immediately AFTER the name (and the shared
                badge when present), which is where `paintSource()` inserts it
                on a Blade row
                (`name.parentNode.insertBefore(link, name.nextSibling)`). */}
            {current.sourceUrl !== null && current.sourceUrl !== '' && props.renderSourceLink !== undefined && (
              <View style={styles.sourceLink} testID={part('source')}>
                {props.renderSourceLink(current.sourceUrl)}
              </View>
            )}

            {/* The pending marker's words — see `MineRowVocabulary.pending`. */}
            {task.pending === true && props.vocabulary.pending !== undefined && props.vocabulary.pending !== '' && (
              <Text style={styles.pendingText} numberOfLines={1} testID={part('pending')}>
                {props.vocabulary.pending}
              </Text>
            )}

            {/* The held list's chip and its way back — see `MineListRowCommon.held`. */}
            {task.held !== undefined && (
              <>
                <Text style={styles.pendingText} numberOfLines={1} testID={part('held')}>
                  {task.held.chip}
                </Text>
                <Pressable onPress={task.held.onBack} accessibilityLabel={task.held.backLabel} testID={part('held-back')}>
                  <Text style={styles.heldBack}>{task.held.backLabel}</Text>
                </Pressable>
              </>
            )}
          </View>

          {/* `:336`'s sub-count chip — `ListHost.tsx` computed this from the
              FILTERED children, never from a raw `subtasksCount`.

              ⚠️ REVISED, STAGE 2B ROUND 2 — `.tasks-disclose`, NOT
              `.tasks-chip` (`app.css:7868-7898`). `list-row.blade.php:333-338`'s
              own comment is explicit that this is a SIGN, never a second
              thing claiming to open the branch — plain glyph and text in
              `--faint`, no pill, no border, no background. This file drew it
              as a bordered pill identical to the repeat/blocked chips until
              this pass. */}
          {task.subCount !== null && (
            <View style={styles.disclose} testID={part('subcount')}>
              <Text style={styles.discloseText} accessibilityLabel={props.vocabulary.subtasks} title={props.vocabulary.subtasks}>
                {props.icon(GLYPH.subcount)} {task.subCount.done}/{task.subCount.total}
              </Text>
            </View>
          )}

          {/* `:353`'s repeat chip — ALWAYS RENDERED, hidden when it does not
              repeat, exactly as Blade draws it (the drawer writes into this
              slot at a later stage; a chip that is absent has none to write
              into). Neutral pill — `app.css:706-722`, no modifier class — so
              `styles.chip` alone is still correct here. */}
          <View style={[styles.chip, !task.repeats && styles.hiddenChip]} testID={part('repeat')}>
            <Text style={styles.chipText} accessibilityLabel={props.vocabulary.repeats} title={props.vocabulary.repeats}>
              {props.icon(GLYPH.repeat)}
            </Text>
          </View>

          {/* `:376`'s blocked chip — same always-rendered rule.

              ⚠️ REVISED, STAGE 2B ROUND 2 — `.tasks-chip--blocked`'s OWN
              COLOURS (`app.css:7488-7493`): `--brick` text on `--brick-tint`,
              a warning pill rather than the neutral one every other fact here
              draws. */}
          <View
            style={[styles.chip, styles.chipBlocked, task.blockedCount === 0 && styles.hiddenChip]}
            dataSet={{ fact: 'blocked', blockedChip: '' }}
            testID={part('blocked')}
          >
            <Text style={[styles.chipText, styles.chipTextBlocked]} accessibilityLabel={task.blockedTooltip} title={task.blockedTooltip}>
              {props.icon(GLYPH.blocked)}
            </Text>
            {/* ⚠️ `title` ON BOTH SIBLINGS, `accessibilityLabel` ON NEITHER BUT
                THE FIRST — `MineCard.tsx`'s own note: Blade's `title` sat on
                the OUTER `<span>`, so hovering either half showed it, and
                duplicating the string is the nearest portable equivalent. The
                ACCESSIBLE NAME is not the same question: two labelled nodes
                are announced twice, which one `<span>` never was. */}
            <Text
              style={[styles.chipText, styles.chipTextBlocked]}
              title={task.blockedTooltip}
              dataSet={{ blockedCount: '' }}
            >
              {String(task.blockedCount)}
            </Text>
          </View>

          {/* `:385`'s promoted-parent chip — still a fact only, not the
              working link Blade draws (`data-open-task` to the PARENT's own
              id, not this row's). `MineRowEditing.onOpenTask` exists as of
              this pass, but it is this ROW's own way into the drawer — wiring
              it to a DIFFERENT task's id is a real fix this batch leaves
              named rather than made in passing, since nothing on this round's
              own build list asks for it. See this file's own report. */}
          {task.promotedFrom != null && (
            <View
              style={[styles.chip, styles.chipPromoted]}
              testID={part('promoted')}
              dataSet={{ tip: task.promotedFrom.tooltip }}
            >
              <Text
                style={[styles.chipText, styles.chipTextPromoted]}
                accessibilityLabel={task.promotedFrom.tooltip}
                numberOfLines={1}
              >
                {props.icon(GLYPH.parentBack)} {task.promotedFrom.title}
              </Text>
            </View>
          )}

          {/* `:423-429`'s static section-pick chip — STAYS HERE, outside the
              tools cluster below, exactly where Blade draws it: "a fact does
              not live in a group that appears on hover" (that comment,
              verbatim). Drawn only when the editable picker is NOT — see this
              file's own top docblock on the move. */}
          {task.editing === undefined && task.sectionName !== null && (
            <Text
              style={styles.sectionPickGlyph}
              role="img"
              accessibilityLabel={`${props.vocabulary.sections}: ${task.sectionName}`}
              title={task.sectionName}
              testID={part('section-pick')}
            >
              {props.icon(GLYPH.section)}
            </Text>
          )}

          {/* `:433-536`'s tools cluster — Blade's own order: the editable
              section picker (moved here, see top docblock), `open`, `⋯`.
              Hidden at rest, revealed on `revealed` (hover, a tool's own
              focus, or the picker's own panel being open), permanent on a
              coarse pointer.

              Over the title's tail on a fine pointer (`styles.toolsOverlay`),
              Blade's own desktop rule (`app.css:5987-6033`): at rest it takes
              no width and no clicks (`pointerEvents`), so the title keeps
              the whole cell. */}
          {hasTools && (
            <View
              style={[styles.tools, !pointerIsCoarse && styles.toolsOverlay, !pointerIsCoarse && { backgroundColor: hovered ? tokens['surface-2'] : tokens.surface }, !revealed && styles.toolsHidden]}
              pointerEvents={revealed ? 'auto' : 'none'}
              testID={part('tools')}
            >
              {task.editing !== undefined && (
                <MineInlinePicker
                  icon={props.icon}
                  placement={pickerPlacement}
                  value={String(current.sectionId ?? '')}
                  options={task.editing.sectionOptions}
                  accessibilityLabel={props.vocabulary.sections}
                  // ⚠️ AN ICON, NOT THE SECTION'S NAME — `list-row.blade.php:459-465`
                  // argues it: "'Which section' had 12% of the table to itself
                  // — a select repeated down every row, stating something the
                  // reader can already read off the HEADING the row is sitting
                  // under." Measured on the running Blade page, 2026-09-10:
                  // that control is 24px and the whole cluster 99px. Drawn
                  // with its words this trigger was wider than the open button
                  // and the ⋯ together, on every row of a column whose whole
                  // problem is width.
                  glyph={GLYPH.section}
                  onChange={(next) => edits.commitSection(next === '' ? null : Number(next))}
                  onOpenChange={(open) => {
                    setSectionPickOpen(open);
                    onPanelOpen(open);
                  }}
                  testID={part('section-pick')}
                />
              )}

              {task.onOpenTask !== undefined && (
                <Pressable
                  role="button"
                  accessibilityLabel={props.vocabulary.openTaskDetails ?? ''}
                  aria-describedby={rowNameId(task.id)}
                  onFocus={onToolsFocus}
                  onBlur={onToolsBlur}
                  onPress={() => task.onOpenTask?.(task.id)}
                  style={(state) => [styles.toolButton, pointerIsCoarse && styles.toolButtonCoarse, state.hovered && styles.toolButtonHot]}
                  dataSet={{ openTask: String(task.id), tip: props.vocabulary.openTaskDetails ?? '' }}
                  testID={part('open')}
                >
                  <Text style={styles.toolGlyph}>{props.icon(GLYPH.open)}</Text>
                </Pressable>
              )}

              {task.onRowMenu !== undefined && (
                <Pressable
                  role="button"
                  accessibilityLabel={props.vocabulary.rowMenu ?? ''}
                  aria-describedby={rowNameId(task.id)}
                  aria-haspopup="true"
                  onFocus={onToolsFocus}
                  onBlur={onToolsBlur}
                  onPress={() => task.onRowMenu?.(task.id)}
                  style={(state) => [styles.toolButton, pointerIsCoarse && styles.toolButtonCoarse, state.hovered && styles.toolButtonHot]}
                  dataSet={{ rowMenu: '', rowMenuFor: String(task.id), tip: props.vocabulary.rowMenu ?? '' }}
                  testID={part('row-menu')}
                >
                  <Text style={styles.toolGlyph}>{props.icon(GLYPH.rowMenu)}</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>

        <MineListCells
          onPanelOpen={onPanelOpen}
          columns={props.columns}
          row={task}
          done={localDone}
          icon={props.icon}
          vocabulary={props.vocabulary}
          isLastRow={props.isLastRow}
          textScale={props.textScale}
          edit={
            task.editing === undefined
              ? undefined
              : {
                  editing: task.editing,
                  current,
                  commitUpdate: edits.commitUpdate,
                  commitAssign: edits.commitAssign,
                  commitAddCollaborator: edits.commitAddCollaborator,
                  commitLabels: edits.commitLabels,
                  commitField: edits.commitField,
                  settleDue: edits.settleDue,
                }
          }
          testIDPrefix={props.testID}
          revealed={revealed}
        />
      </View>

      {task.children.length > 0 && expanded && (
        <View testID={part('children')} dataSet={{ mineChildrenOf: String(task.id) }}>
          {task.children.map((child) => (
            <MineListChildRow
              key={child.id}
              task={child}
              columns={props.columns}
              vocabulary={props.vocabulary}
              icon={props.icon}
              renderSourceLink={props.renderSourceLink}
              pointerIsCoarse={props.pointerIsCoarse}
              onRaisedChange={props.onRaisedChange}
              isLastRow={props.isLastRow}
              textScale={props.textScale}
              testID={props.testID}
            />
          ))}
        </View>
      )}
    </View>
  );
}

interface MineListChildRowProps {
  task: MineListChildTask;
  columns: MineColumn[];
  vocabulary: MineRowVocabulary;
  icon: (glyph: string) => React.ReactNode;
  /** See `MineListRowProps.renderSourceLink` — a child row draws its own, `list-subtree.blade.php:254`. */
  renderSourceLink?: (url: string) => React.ReactNode;
  /** See `MineListRowProps.pointerIsCoarse` — a child's tools are hover-revealed too, and a finger cannot hover. */
  pointerIsCoarse?: boolean;
  onRaisedChange?: (raised: boolean) => void;
  /**
   * See `MineListRowProps.isLastRow` — a child's cells flip their pickers
   * upwards on the same rule, and the value is the PARENT's own: a sub-tree
   * is drawn under its parent, so the children of the last row are the last
   * thing on the list.
   *
   * ⚠️ IT WAS READ BEFORE IT WAS DECLARED. `MineListChildRow` has passed
   * `props.isLastRow` down to `MineListCells` since it shipped and this
   * interface never carried the key, so every sub-task got `undefined` and
   * opened its assignee/section/priority pickers DOWNWARD off the bottom of
   * the viewport. A `tsc` error nobody ran — vitest does not typecheck, and
   * no test asserts a picker's placement.
   */
  isLastRow?: boolean;
  /** See `MineListRowProps.textScale` — the parent's own, unchanged for its children. */
  textScale?: number;
  testID?: string;
}

/**
 * One direct sub-task — `list-subtree.blade.php:97-260`'s own row, minus the
 * three facts a child never carries (see `MineListChildTask`'s own docblock).
 * Not exported: a child never appears outside a `MineListRow`'s own tree.
 * Carries the identical edit machinery as the parent — see this file's own
 * top docblock on `$childCanEdit`/`$childOwnsPickers`.
 */
function MineListChildRow(props: MineListChildRowProps): React.ReactElement {
  const tokens = useTokens();
  const { task } = props;
  const styles = rowStyles(tokens, props.textScale ?? 1);
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-child-${name}-${task.id}`);
  // `list-row.blade.php:48`, same rule per row — see `MineListRow`'s own `hasCheck`.
  const hasCheck = task.canEdit && task.kind !== 'approval';
  const edits = useRowEdits(task);
  const { current, flash, localDone } = edits;
  const showOpenSubtasks = !localDone && (task.openSubtasks ?? 0) > 0;
  const openSubtasksWords = showOpenSubtasks ? props.vocabulary.openSubtasks?.(task.openSubtasks ?? 0) : undefined;
  const checkTone = priorityTick(tokens, task.editing ? current.priority : task.priorityValue);

  // ⚠️ A COUNTER, NOT A BOOLEAN. A row can hold several popups (priority,
  // assignee, section, a select field, labels) and they are independent, so
  // one closing while another is open must not drop the row back down.
  const [openPanels, setOpenPanels] = React.useState(0);
  const openPanelsRef = React.useRef(0);
  openPanelsRef.current = openPanels;
  const onRaisedChangeRef = React.useRef(props.onRaisedChange);
  onRaisedChangeRef.current = props.onRaisedChange;

  const onPanelOpen = React.useCallback((open: boolean): void => {
    setOpenPanels((count) => Math.max(0, count + (open ? 1 : -1)));
    onRaisedChangeRef.current?.(open);
  }, []);

  React.useEffect(() => {
    return () => {
      if (openPanelsRef.current > 0) {
        onRaisedChangeRef.current?.(false);
      }
    };
  }, []);

  // The same hover/focus reveal the parent row keeps — see its own comment.
  // `list-subtree.blade.php:292-320` draws the child's own `.tasks-row-tools`
  // under the identical rule.
  const [hovered, setHovered] = useState(false);
  const [toolsFocused, setToolsFocused] = useState(false);
  const pointerIsCoarse = props.pointerIsCoarse === true;
  const revealed = hovered || toolsFocused || pointerIsCoarse;
  const hasTools = task.onOpenTask !== undefined || task.onRowMenu !== undefined;

  return (
    <View
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      style={[
        styles.row,
        hovered && styles.rowHover,
        openPanels > 0 && styles.rowRaised,
        flash === 'saved' && styles.flashSaved,
        flash === 'refused' && styles.flashRefused,
        task.pending === true && !!props.vocabulary.pending && styles.pending,
      ]}
      // ⚠️ THE SAME CONTRACT THE PARENT ROW WEARS, AND A SUB-TASK NEEDS EVERY
      // PART OF IT — `list-subtree.blade.php:107-111`. Without it
      // `web/menu/row.ts` matched nothing on a child row, so a sub-task had no menu by any
      // route at all. `defaultDepth` is 1 because that is what being a child
      // means here; the list draws two levels and never three.
      dataSet={{ ...taskRowDataSet(task, localDone, 1), mineRowFor: String(task.id) }}
      id={rowNameId(task.id)}
      accessibilityLabel={current.title}
      // ⚠️ A TAB STOP, like the parent — `list-subtree.blade.php:106` gives the
      // child `<tr>` `tabindex="0"` too, and it is what a keyboard reader
      // reaches the ⋯ and the drawer through.
      tabIndex={0}
      testID={part('row')}
    >
      <View dataSet={{ mineTaskNameCell: '', mineListColumn: 'title' }} style={styles.mainCell}>
        {task.canEdit && task.canArrange === true && task.sortable === true ? (
          <View style={[styles.grip, pointerIsCoarse ? styles.gripCoarse : !revealed && styles.gripHidden]}
            dataSet={{ mineGrip: '' }} aria-hidden testID={part('grip')}>
            <Text style={styles.gripGlyph} title={props.vocabulary.dragHint}>{props.icon(GLYPH.grip)}</Text>
          </View>
        ) : <View style={styles.gripGap} />}

        {/* `list-subtree.blade.php:187-227`'s indent — space, not nesting:
            "a row is a <tr> and cannot contain another one." Depth is always
            1 here (the list draws two levels, never three), so the fixed
            `fa-turn-up` reply arrow the source always draws stands in for
            `padding-left: depth * 1.1rem`. */}
        <Text style={styles.nestedArrow}>{props.icon(GLYPH.nested)}</Text>

        {/* Same rule as the parent row's own completion mark — see
            `MineListRow`'s own comment beside it. */}
        {hasCheck ? (
          <Pressable
            role="checkbox"
            accessibilityState={{ checked: localDone, disabled: task.disabled === true }}
            disabled={task.disabled === true}
            dataSet={{ complete: String(task.id) }}
            onPress={() => task.onToggleDone?.(task.id)}
            style={[styles.checkbox, localDone ? styles.checkboxChecked : checkTone]}
            accessibilityLabel={
              openSubtasksWords ? `${props.vocabulary.markComplete}, ${openSubtasksWords}` : localDone ? props.vocabulary.markIncomplete : props.vocabulary.markComplete
            }
            aria-describedby={rowNameId(task.id)}
            testID={part('checkbox')}
          >
            {localDone && <Text style={styles.checkboxTick}>{props.icon(GLYPH.checkTick)}</Text>}
            {showOpenSubtasks && <Text style={[styles.checkboxGlyph, checkTone && { color: checkTone.borderColor }]}>{props.icon(SUBTASK_TICK_GLYPH)}</Text>}
          </Pressable>
        ) : (
          localDone && (
            <Text style={styles.doneGlyph} accessibilityLabel={props.vocabulary.markIncomplete} title={props.vocabulary.markIncomplete}>
              {props.icon(GLYPH.done)}
            </Text>
          )
        )}

        <View style={styles.titleLine}>
          {/* Same two-colour fix as the parent row's own — see its comment. */}
          {kindGlyph(task.kind) !== null && (
            <Text
              style={[styles.kindGlyph, task.kind === 'milestone' && styles.kindGlyphMilestone]}
              accessibilityLabel={kindLabel(task.kind, props.vocabulary) ?? undefined}
            >
              {props.icon(kindGlyph(task.kind) as string)}
            </Text>
          )}

          {task.editing === undefined ? (
            <Text style={[styles.title, localDone && styles.titleDone]} numberOfLines={1} dataSet={{ tip: task.title, tipDelay: TRUNCATED_TIP_DELAY }} testID={part('title')}>
              {task.title}
            </Text>
          ) : (
            <MineEditableText
              value={current.title}
              resetToken={edits.titleReset}
              adoptToken={edits.titleAdopt}
              onCommit={(next) => edits.commitUpdate('title', 'title', next)}
              onPaste={edits.commitTitlePaste}
              accessibilityLabel={props.vocabulary.tasksField ?? ''}
              maxLength={255}
              renameOnRequest
              onOpen={task.onOpenTask === undefined ? undefined : () => task.onOpenTask?.(task.id)}
              sizesToContent
              style={[styles.title, styles.editableTitle, localDone && styles.titleDone]}
              testID={part('title')}
            />
          )}

          {/* `list-subtree.blade.php:254`'s own source link — the same shape a
              top-level row draws, in the same place. */}
          {current.sourceUrl !== null && current.sourceUrl !== '' && props.renderSourceLink !== undefined && (
            <View style={styles.sourceLink} testID={part('source')}>
              {props.renderSourceLink(current.sourceUrl)}
            </View>
          )}

          {/* The pending marker's words — see `MineRowVocabulary.pending`. */}
          {task.pending === true && props.vocabulary.pending !== undefined && props.vocabulary.pending !== '' && (
            <Text style={styles.pendingText} numberOfLines={1} testID={part('pending')}>
              {props.vocabulary.pending}
            </Text>
          )}
        </View>

        {/* `list-subtree.blade.php:254-264`'s own count-only sign — never a
            twisty. A grandchild is never drawn in the list; the drawer is.
            Same `.tasks-disclose`-not-`.tasks-chip` fix as the parent row's
            own sub-count — see its comment. */}
        {task.nestedCount !== null && (
          <View style={styles.disclose} testID={part('nested')}>
            <Text style={styles.discloseText} accessibilityLabel={props.vocabulary.nestedSubtasks} title={props.vocabulary.nestedSubtasks}>
              {props.icon(GLYPH.subcount)} {task.nestedCount.done}/{task.nestedCount.total}
            </Text>
          </View>
        )}

        {/* Same `.tasks-chip--blocked` colour fix as the parent row's own — see its comment. */}
        <View
          style={[styles.chip, styles.chipBlocked, task.blockedCount === 0 && styles.hiddenChip]}
          dataSet={{ fact: 'blocked', blockedChip: '' }}
          testID={part('blocked')}
        >
          <Text style={[styles.chipText, styles.chipTextBlocked]} accessibilityLabel={task.blockedTooltip} title={task.blockedTooltip}>
            {props.icon(GLYPH.blocked)}
          </Text>
          {/* `title` on both, the accessible name on one — see the parent row. */}
          <Text
            style={[styles.chipText, styles.chipTextBlocked]}
            title={task.blockedTooltip}
            dataSet={{ blockedCount: '' }}
          >
            {String(task.blockedCount)}
          </Text>
        </View>

        {/* `list-subtree.blade.php:292-320`'s own tool cluster — the open
            button and the ⋯, on the same hover rule as the parent row's.
            ⚠️ AND NO SECTION PICKER: a sub-task's section is its parent's, and
            Blade draws none for a child (`:107-111` carries `data-section-id`
            as a fact and nothing to change it with). */}
        {hasTools && (
          <View
            style={[styles.tools, !pointerIsCoarse && styles.toolsOverlay, !pointerIsCoarse && { backgroundColor: hovered ? tokens['surface-2'] : tokens.surface }, !revealed && styles.toolsHidden]}
            pointerEvents={revealed ? 'auto' : 'none'}
            testID={part('tools')}
          >
            {task.onOpenTask !== undefined && (
              <Pressable
                role="button"
                accessibilityLabel={props.vocabulary.openTaskDetails ?? ''}
                aria-describedby={rowNameId(task.id)}
                onFocus={() => setToolsFocused(true)}
                onBlur={() => setToolsFocused(false)}
                onPress={() => task.onOpenTask?.(task.id)}
                style={(state) => [styles.toolButton, pointerIsCoarse && styles.toolButtonCoarse, state.hovered && styles.toolButtonHot]}
                dataSet={{ openTask: String(task.id), tip: props.vocabulary.openTaskDetails ?? '' }}
                testID={part('open')}
              >
                <Text style={styles.toolGlyph}>{props.icon(GLYPH.open)}</Text>
              </Pressable>
            )}

            {task.onRowMenu !== undefined && (
              <Pressable
                role="button"
                accessibilityLabel={props.vocabulary.rowMenu ?? ''}
                aria-describedby={rowNameId(task.id)}
                aria-haspopup="true"
                onFocus={() => setToolsFocused(true)}
                onBlur={() => setToolsFocused(false)}
                onPress={() => task.onRowMenu?.(task.id)}
                style={(state) => [styles.toolButton, pointerIsCoarse && styles.toolButtonCoarse, state.hovered && styles.toolButtonHot]}
                dataSet={{ rowMenu: '', rowMenuFor: String(task.id), tip: props.vocabulary.rowMenu ?? '' }}
                // ⚠️ `menu`, NOT `row-menu` — the parent row's own name. A
                // child's `part()` already prefixes `mine-row-child-`, so
                // `row-menu` would spell `mine-row-child-row-menu-{id}`, which
                // a `[data-testid^="mine-row-child-row-"]` selector counts as
                // a ROW. That is the same ambiguity a duplicate `testID` on
                // the due cell caused a round ago, said in a prefix instead of
                // a whole id. Caught by `ListHost.test.tsx`'s branch test.
                testID={part('menu')}
              >
                <Text style={styles.toolGlyph}>{props.icon(GLYPH.rowMenu)}</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>

      <MineListCells
          onPanelOpen={onPanelOpen}
        columns={props.columns}
        row={task}
        done={localDone}
        icon={props.icon}
        vocabulary={props.vocabulary}
        isLastRow={props.isLastRow}
        textScale={props.textScale}
        edit={
          task.editing === undefined
            ? undefined
            : {
              editing: task.editing,
              current,
              commitUpdate: edits.commitUpdate,
              commitAssign: edits.commitAssign,
              commitAddCollaborator: edits.commitAddCollaborator,
              commitLabels: edits.commitLabels,
              commitField: edits.commitField,
              settleDue: edits.settleDue,
            }
        }
        testIDPrefix={props.testID === undefined ? undefined : `${props.testID}-child`}
        revealed={revealed}
      />
    </View>
  );
}

/** Every commit function a cell needs, plus the live state to read them against — built once per row by both row components above. */
interface MineListCellsEdit {
  editing: MineRowEditing;
  current: MineRowCurrent;
  commitUpdate: (field: 'title' | 'priority' | 'due_date', key: 'title' | 'priority' | 'due', next: string) => void;
  commitAssign: (next: number | null) => void;
  commitAddCollaborator: (personId: number) => void;
  commitLabels: (next: number[]) => void;
  commitField: (fieldId: number, next: string) => void;
  /** A day the SHARED SCHEDULE PANEL has already written — see `MineRowEdits.settleDue`. */
  settleDue: (day: string) => void;
}

/**
 * The columns past the name cell — `$columnPlan`'s own `@foreach`
 * (`list-row.blade.php:559-746`), shared between a top-level row and a child:
 * "a fact added to one has to be added to the other" is Blade's own comment
 * about why the two are drawn twice there; here they are one function.
 */
function MineListCells({
  columns,
  row,
  done,
  icon,
  vocabulary,
  edit,
  testIDPrefix,
  onPanelOpen,
  revealed,
  isLastRow,
  textScale,
}: {
  columns: MineColumn[];
  row: MineListRowCommon;
  /** The row's LIVE completion state, which can differ from `row.done` after a section move — see `MineListRow`'s own `localDone`. */
  done: boolean;
  icon: (glyph: string) => React.ReactNode;
  vocabulary: MineRowVocabulary;
  /** Present only for a row this reader may edit — undefined draws every cell exactly as stage 1 did. */
  edit?: MineListCellsEdit;
  /** `{prefix}-cell-{columnKey}-{taskId}`, or no testID at all when absent — the prefix a caller's own `part()` already carries. */
  testIDPrefix?: string;
  /** A popup inside these cells opened or closed — see `styles.rowRaised`. */
  onPanelOpen?: (open: boolean) => void;
  /** Whether the row is hovered or coarse pointer revealed. */
  revealed?: boolean;
  /** Whether this row is the last row in its group/table, so menus flip upwards to prevent clipping. */
  isLastRow?: boolean;
  /** `mineColumnWeight()`'s own `scale` — see that function's docblock. Absent is `1`, the identity. */
  textScale?: number;
}): React.ReactElement {
  const tokens = useTokens();
  const styles = cellStyles(tokens);
  const pickerPlacement = isLastRow ? 'top' : 'bottom';
  const cellTestID = (key: string): string | undefined => (testIDPrefix === undefined ? undefined : `${testIDPrefix}-cell-${key}-${row.id}`);

  const priorityOptions: MineOption[] = [
    { value: 'low', label: vocabulary.priorityLow ?? '' },
    { value: 'medium', label: vocabulary.priorityMedium ?? '' },
    { value: 'high', label: vocabulary.priorityHigh ?? '' },
    { value: 'urgent', label: vocabulary.priorityUrgent ?? '' },
  ];

  return (
    <>
      {columns.map((column) => {
        if (column.hidden) return null;

        const style = [styles.cell, { flexGrow: mineColumnWeight(column.key, textScale ?? 1), flexBasis: 0, minWidth: 0 }];
        const cellTID = cellTestID(column.key);

        if (column.key === 'label') {
          // ⚠️ STAGE 2B: THE MENU REPLACES THE PLAIN CHIP LIST WHOLESALE ON
          // AN EDITABLE ROW — `label-cell.blade.php:35` draws the "+" for
          // ANY `$editable` row, not only one that owns the page's pickers
          // (unlike assignee/section/fields): a row from another board still
          // gets a working menu, scoped to that board's own vocabulary. See
          // `MineLabelMenu`'s own docblock on how that vocabulary reaches
          // the wire with no fetch.
          if (edit !== undefined) {
            // ⚠️ ONE UNION IN, TWO RUNS OUT. `current.labelIds` is the whole
            // set (see `MineRowEditing.labelIds`); which vocabulary an id
            // comes from is what decides whether its chip wears the personal
            // ring, and an id in neither is a label the wire named and this
            // page has no entry for — dropped, exactly as it always was.
            const mineOptions = edit.editing.mineLabelOptions ?? [];
            const boardById = new Map(edit.editing.labelOptions.map((option) => [option.id, option]));
            const mineById = new Map(mineOptions.map((option) => [option.id, option]));
            const chipOf = (option: MineLabelOptionShape): LabelChipShape => ({ id: option.id, name: option.name, color: option.color });
            const liveLabels: LabelChipShape[] = [];
            const liveMineLabels: LabelChipShape[] = [];

            for (const id of edit.current.labelIds) {
              const board = boardById.get(id);

              if (board !== undefined) {
                liveLabels.push(chipOf(board));
                continue;
              }

              const mine = mineById.get(id);

              if (mine !== undefined) liveMineLabels.push(chipOf(mine));
            }

            return (
              <View key={column.key} dataSet={{ mineListColumn: column.key }} role="gridcell" style={style} testID={cellTID}>
                <MineLabelMenu
                  onOpenChange={onPanelOpen}
                  labels={liveLabels}
                  mineLabels={liveMineLabels}
                  options={edit.editing.labelOptions}
                  mineOptions={mineOptions}
                  boardGroupLabel={vocabulary.labelsBoard}
                  mineGroupLabel={vocabulary.labelsMine}
                  addLabel={vocabulary.addLabel ?? ''}
                  emptyLabel={vocabulary.noLabelsInSpace}
                  onChange={edit.commitLabels}
                  testID={cellTID === undefined ? undefined : `${cellTID}-menu`}
                />
              </View>
            );
          }

          return (
            <View key={column.key} dataSet={{ mineListColumn: column.key }} role="gridcell" style={style} testID={cellTID}>
              {(row.labels.length > 0 || (row.mineLabels ?? []).length > 0) && (
                <View style={styles.labelsWrap}>
                  {row.labels.map((label) => (
                    <LabelChip key={label.id} label={label} />
                  ))}
                  {/* The reader's own, ringed — see `MineListRowTask.mineLabels`. */}
                  {(row.mineLabels ?? []).map((label) => (
                    <MinePersonalChip key={label.id} label={label} />
                  ))}
                </View>
              )}
            </View>
          );
        }

        if (column.key === 'assignee') {
          // ⚠️ EVERY EDITABLE ROW, NOT ONLY ONE ON THE READER'S OWN BOARD —
          // FIXED. This used to read `edit !== undefined && edit.editing
          // .ownsPickers`, which is not the gate Blade carries:
          // `list-row.blade.php:580`'s `@if ($canEdit)` wraps the `<select>`
          // itself, and `$ownsPickers` decides only what is INSIDE it
          // (`:588-598` — every assignable admin, or just whoever holds the
          // task, *"so the disc has somebody to draw before the fetch"*). A
          // task on a colleague's board was read-only here, which that
          // partial's own comment names as the exact bug the fetch was added
          // to fix: *"this cell used to be printed text there, which meant a
          // click on it fell through to the row and opened the drawer."*
          if (edit !== undefined) {
            return (
              <View
                key={column.key}
                dataSet={{
                  mineListColumn: column.key,
                  tip: edit.editing.assigneeOptions.find((option) => option.value === String(edit.current.assignedTo ?? ''))?.label ?? '',
                  tipDelay: TRUNCATED_TIP_DELAY,
                }}
                role="gridcell"
                style={[style, styles.assigneeCell]}
                testID={cellTID}
              >
                <MineInlinePicker
                  icon={icon}
                  placement={pickerPlacement}
                  onOpenChange={onPanelOpen}
                  value={String(edit.current.assignedTo ?? '')}
                  options={edit.editing.assigneeOptions}
                  searchFrom={5}
                  accessibilityLabel={vocabulary.assigneeField ?? ''}
                  searchLabel={vocabulary.searchPeople ?? ''}
                  noMatchLabel={vocabulary.noPeopleMatch ?? ''}
                  onChange={(next) => edit.commitAssign(next === '' ? null : Number(next))}
                  onOpen={edit.editing.onAssigneeMenu}
                  testID={cellTID === undefined ? undefined : `${cellTID}-picker`}
                />
              </View>
            );
          }

          return (
            <View key={column.key} dataSet={{ mineListColumn: column.key }} role="gridcell" style={[style, styles.assigneeCell]} testID={cellTID}>
              {row.assignee === null ? (
                // ⚠️ THE OUTLINE DISC, NOT THE NAME ALONE — REVISED.
                // `person-disc.blade.php:26-31`'s null branch draws
                // `far fa-circle-user` before the name, exactly as a named
                // assignee draws a face or initials before theirs (`:751-755`
                // isn't this cell; `person-disc` is included unconditionally
                // either way). Dropped in the first port, which is the exact
                // "fixed once already" state that partial's own comment
                // names for the read-only pairing.
                <>
                  <Text style={styles.assignNoneGlyph}>{icon(GLYPH.assignNone)}</Text>
                  <Text style={styles.mutedText} numberOfLines={1}>
                    {vocabulary.unassigned}
                  </Text>
                </>
              ) : (
                <>
                  <Avatar {...row.assignee.avatar} size={20} />
                  <Text style={styles.plainText} numberOfLines={1} dataSet={{ tip: row.assignee.name, tipDelay: TRUNCATED_TIP_DELAY }}>
                    {row.assignee.name}
                  </Text>
                </>
              )}
            </View>
          );
        }

        if (column.key === 'collaborators') {
          const liveCollaborators = edit !== undefined ? edit.current.collaborators : (row.collaborators ?? []);
          const existingIds = new Set(liveCollaborators.map((c) => c.id));
          // ⚠️ `edit.current.assignedTo` IS THE ONLY PLACE THE ASSIGNEE'S ID
          // LIVES. A row's own `assignee` is `{ name, avatar }` — a display
          // shape with no id on it — and the id crosses the wire on
          // `editing.assignedTo`, which `seedCurrent()` reads. A second
          // branch here used to read `row.assignedTo`, a property no row
          // type has ever declared: `undefined` on every render, and
          // unreachable besides, since `canAdd` below already requires
          // `edit`. Deleted 2026-09-15; `ListHost.test.tsx` and
          // `MineListRow.editing.test.tsx` each already prove the exclusion
          // through the line that is left.
          if (edit !== undefined && edit.current.assignedTo !== null) {
            existingIds.add(edit.current.assignedTo);
          }
          const addOptions = (edit?.editing.collaboratorOptions ?? []).filter(
            (opt) => !existingIds.has(Number(opt.value)),
          );
          const canAdd = edit !== undefined && edit.editing.canAddCollaborators === true;

          return (
            <View
              key={column.key}
              dataSet={{ mineListColumn: column.key }}
              role="gridcell"
              style={[style, styles.collaboratorsCell]}
              testID={cellTID}
            >
              <View style={styles.collaboratorsList}>
                {liveCollaborators.map((collaborator) => (
                  <View
                    key={collaborator.id}
                    dataSet={{ tip: collaborator.name }}
                    style={styles.collaboratorAvatarWrap}
                  >
                    <Avatar {...collaborator.avatar} size={20} />
                  </View>
                ))}
              </View>
              {canAdd && (
                <View
                  style={[
                    styles.collaboratorAddWrap,
                    !revealed && styles.collaboratorAddHidden,
                  ]}
                >
                  <MineInlinePicker
                    icon={icon}
                    placement={pickerPlacement}
                    onOpenChange={onPanelOpen}
                    onOpen={edit.editing.onCollaboratorMenu}
                    value=""
                    options={addOptions}
                    glyph={GLYPH.addCollaborator}
                    searchFrom={5}
                    accessibilityLabel={vocabulary.addCollaborator ?? ''}
                    searchLabel={vocabulary.searchPeople ?? ''}
                    noMatchLabel={vocabulary.noPeopleMatch ?? ''}
                    emptyLabel={vocabulary.noColleaguesInSpace ?? 'No colleagues available in this space'}
                    onChange={(next) => {
                      if (next !== '') {
                        edit.commitAddCollaborator(Number(next));
                      }
                    }}
                    testID={cellTID === undefined ? undefined : `${cellTID}-picker`}
                  />
                </View>
              )}
              {/* ⚠️ ONLY AN EXPLICIT `false` — "this task is personal-only".
                  Absent is a host that offers no add at all (the desktop's
                  read-only column), which must not draw the notice. */}
              {edit !== undefined && edit.editing.canAddCollaborators === false && (
                <View
                  style={[
                    styles.collaboratorAddWrap,
                    !revealed && styles.collaboratorAddHidden,
                  ]}
                  // ⚠️ THE `dataSet` ABOVE IS THE TOOLTIP, and it is the only one
                  // this file has ever drawn — the other three sites say the
                  // same thing the same way. A `title` prop beside it did
                  // nothing: React Native has no hover tooltip, so `ViewProps`
                  // carries no `title` and `View` hands react-native-web a
                  // closed allow-list that never held one. (`Text` and
                  // `Pressable` DO take one, through `useTitledRef`.)
                  testID={cellTID === undefined ? undefined : `${cellTID}-info`}
                >
                  <Text style={styles.collaboratorInfoGlyph}>
                    {icon(GLYPH.info)}
                  </Text>
                </View>
              )}
            </View>
          );
        }

        if (column.key === 'due') {
          if (edit !== undefined) {
            return (
              <MineDueCell
                key={column.key}
                value={edit.current.due}
                done={done}
                editing={edit.editing}
                vocabulary={vocabulary}
                icon={icon}
                onCommit={(next) => edit.commitUpdate('due_date', 'due', next)}
                onPanelSaved={edit.settleDue}
                style={style}
                testID={cellTID}
              />
            );
          }

          // ⚠️ PLAIN TEXT, NOT `DateChip` — REVISED. `date-field.blade.php:87`'s
          // read-only branch is a bare `<span class="tasks-date-label">`: no
          // background, no border (`app.css:6059-6076`), brick and bold ONLY
          // while overdue (`app.css:6084`'s `.tasks-date.is-overdue
          // .tasks-date-label`). `DateChip`'s pill is the shape every OTHER
          // due date in the product draws (search, the board, Home, the
          // drawer) — this is the one place that is not a pill in Blade
          // either, so drawing one here was inventing rather than porting.
          // ⚠️ AND AN EMPTY CELL IS NOT BLANK — REVISED. `list-row.blade.php:721`
          // passes `'emptyIcon' => 'far fa-calendar'` to `date-field.blade.php`,
          // whose read-only branch draws it whenever `$dateValue === ''`
          // (`:87`) — the same "an outline glyph invites a date, blank says
          // nothing" argument the assignee cell's own disc makes. Dropped in
          // the first port; `row.due === null` used to draw truly nothing.
          return (
            <View key={column.key} dataSet={{ mineListColumn: column.key }} role="gridcell" style={style} testID={cellTID}>
              {row.due !== null ? (
                <Text
                  style={[styles.plainText, row.due.tone === 'overdue' && styles.dueOverdue]}
                  numberOfLines={1}
                  title={row.due.title}
                >
                  {row.due.text}
                </Text>
              ) : (
                <Text style={styles.dueEmptyGlyph}>{icon(GLYPH.dueEmpty)}</Text>
              )}
            </View>
          );
        }

        if (column.key === 'priority') {
          if (edit !== undefined) {
            return (
              <View key={column.key} dataSet={{ mineListColumn: column.key }} role="gridcell" style={style} testID={cellTID}>
                <MineInlinePicker
                  icon={icon}
                  placement={pickerPlacement}
                  onOpenChange={onPanelOpen}
                  value={edit.current.priority}
                  options={priorityOptions}
                  accessibilityLabel={vocabulary.priorityField ?? ''}
                  onChange={(next) => edit.commitUpdate('priority', 'priority', next)}
                  testID={cellTID === undefined ? undefined : `${cellTID}-picker`}
                />
              </View>
            );
          }

          return (
            <View key={column.key} dataSet={{ mineListColumn: column.key }} role="gridcell" style={style} testID={cellTID}>
              {row.priority !== null && (
                <View style={[styles.priorityChip, priorityToneStyle(styles, row.priority.tone)]}>
                  <Text style={[styles.chipText, priorityToneTextStyle(styles, row.priority.tone)]}>{row.priority.label}</Text>
                </View>
              )}
            </View>
          );
        }

        if (column.key === 'space') {
          return (
            <View key={column.key} dataSet={{ mineListColumn: column.key }} role="gridcell" style={[style, styles.visibilityCell]} testID={cellTID}>
              <Text style={styles.visibilityGlyph}>{icon(row.visibility.ownBoard ? GLYPH.onlyMe : GLYPH.board)}</Text>
              <Text style={styles.plainText} numberOfLines={1} dataSet={{ tip: row.visibility.label, tipDelay: TRUNCATED_TIP_DELAY }}>
                {row.visibility.label}
              </Text>
            </View>
          );
        }

        if (column.key === 'workspace') {
          const name = (row.workspaceName ?? '').trim();

          return (
            <View key={column.key} dataSet={{ mineListColumn: column.key }} role="gridcell" style={[style, styles.visibilityCell]} testID={cellTID}>
              {name !== '' && (
                <>
                  <Text style={styles.visibilityGlyph}>{icon(GLYPH.workspace)}</Text>
                  <Text style={styles.plainText} numberOfLines={1} dataSet={{ tip: name, tipDelay: TRUNCATED_TIP_DELAY }}>
                    {name}
                  </Text>
                </>
              )}
            </View>
          );
        }

        // A board's own field — `field-cell.blade.php`'s read-only branch.
        // See this file's own docblock: the RAW value, not
        // `TaskFieldService::display()`'s formatted one.
        const field = row.fields.find((entry) => entry.key === column.key);

        if (edit !== undefined) {
          const editableField = edit.editing.fields.find((entry) => entry.key === column.key);

          if (editableField !== undefined) {
            const liveValue = edit.current.fields[String(editableField.fieldId)] ?? editableField.value;

            return (
              <View key={column.key} dataSet={{ mineListColumn: column.key }} role="gridcell" style={style} testID={cellTID}>
                {editableField.type === 'checkbox' && (
                  <MineFieldCheckbox
                    checked={liveValue === '1'}
                    onToggle={() => edit.commitField(editableField.fieldId, liveValue === '1' ? '' : '1')}
                    accessibilityLabel={editableField.label}
                    icon={icon}
                    testID={cellTID === undefined ? undefined : `${cellTID}-checkbox`}
                  />
                )}

                {editableField.type === 'select' && (
                  <MineInlinePicker
                    icon={icon}
                    placement={pickerPlacement}
                    onOpenChange={onPanelOpen}
                    value={liveValue}
                    options={[{ value: '', label: '—' }, ...(editableField.choices ?? [])]}
                    accessibilityLabel={editableField.label}
                    onChange={(next) => edit.commitField(editableField.fieldId, next)}
                    testID={cellTID === undefined ? undefined : `${cellTID}-picker`}
                  />
                )}

                {(editableField.type === 'text' || editableField.type === 'number' || editableField.type === 'date') && (
                  <MineEditableText
                    value={liveValue}
                    onCommit={(next) => edit.commitField(editableField.fieldId, next)}
                    accessibilityLabel={editableField.label}
                    // ⚠️ A NUMBER FIELD IS A TEXT INPUT, DELIBERATELY —
                    // `field-cell.blade.php`'s own docblock: `type="number"`
                    // refuses "1,5" silently and `TaskFieldService` accepts
                    // both and normalises. `inputMode="decimal"` asks for the
                    // numeric keyboard without narrowing what may be typed.
                    inputMode={editableField.type === 'number' ? 'decimal' : 'text'}
                    placeholder={editableField.type === 'date' ? 'YYYY-MM-DD' : undefined}
                    style={[styles.plainText, styles.editableField]}
                    testID={cellTID === undefined ? undefined : `${cellTID}-input`}
                  />
                )}
              </View>
            );
          }
        }

        return (
          <View key={column.key} dataSet={{ mineListColumn: column.key }} role="gridcell" style={style} testID={cellTID}>
            {field !== undefined &&
              field.text !== '' &&
              (field.color != null && field.color !== '' ? (
                <View style={[styles.priorityChip, { backgroundColor: tokens['surface-2'], borderColor: field.color }]}>
                  <Text style={[styles.chipText, { color: field.color }]}>{field.text}</Text>
                </View>
              ) : (
                <Text style={styles.plainText} numberOfLines={1} dataSet={{ tip: field.text, tipDelay: TRUNCATED_TIP_DELAY }}>
                  {field.text}
                </Text>
              ))}
          </View>
        );
      })}
    </>
  );
}

/**
 * The due cell of a row this reader may edit — `date-field.blade.php`'s
 * editable branch, which is a WORDS BUTTON over a real `<input type="date">`.
 *
 * ⚠️ THE WORDS ARE THE CONTROL, AND THAT PARTIAL SAYS WHY IN ITS OWN FIRST
 * LINE: *"A native date input renders in the browser's own format and no
 * stylesheet reaches inside it, so every screen here used to show
 * '22/08/2026' in a box with 'Saturday' printed underneath — twice the
 * height, saying the same thing twice."* A prior round of this port drew a
 * free-text `YYYY-MM-DD` box, which is that state minus the calendar, minus
 * native validation and minus the date keyboard: on a phone it is the
 * difference between tapping a day and typing thirteen characters.
 *
 * ⚠️ THE INPUT IS RENDERED WHETHER OR NOT IT IS OPEN, and that is Safari, not
 * tidiness — `date-field.blade.php:67-69`: *"the field has to be focusable the
 * instant the label is pressed, and an element that is `display: none` until
 * the same tick cannot take focus."* Tier A therefore keeps `open` as state
 * and hands it to the renderer; it never CONDITIONS the renderer on it.
 * `.tasks-date.is-editing .tasks-date-label { display: none }` is the other
 * half — the words go while the picker is up.
 *
 * ⚠️ AND THE PICKER ITSELF IS TIER B'S — `MineDateInputOptions`. `@piju/ui`
 * has no date-type input and a native host would offer its own; what stays
 * here is the layout, the words, the clear button and when each is drawn.
 *
 * ⚠️ NO HOVER-ONLY PLUS. `app.css:6108-6117` draws `.tasks-date-plus` at
 * `visibility: hidden` until the ROW is hovered, and Tier A has no row-hover
 * channel to a cell (see `MineListView`'s own note on the same gap for the
 * section count pill). The outline calendar an empty cell draws is the half
 * that survives; the plus is a disclosed miss, not a silent one.
 *
 * ⚠️ AND NONE OF THE ABOVE IS DRAWN AT ALL WHEN THE HOST HAS THE PRODUCT'S
 * OWN SCHEDULE PANEL — `MineRowEditing.renderDatePanelCell`. The cell is
 * whole or it is not: a host that owns the anchor owns the words and the ✕
 * with it, because the panel has to be measured against a real element at
 * press time and nothing portable can do that. What stays here either way is
 * the GRIDCELL — the column's own width and its `role` — plus every value the
 * host is handed, so nothing is computed twice and no second clock or second
 * vocabulary reaches one cell.
 */
function MineDueCell(props: {
  value: string;
  /** This row's own live completion state — `date-field.blade.php`'s `data-done`, which `overdue()` reads. */
  done: boolean;
  editing: MineRowEditing;
  vocabulary: MineRowVocabulary;
  icon: (glyph: string) => React.ReactNode;
  onCommit: (next: string) => void;
  /** A panel that wrote this row's day behind this file's back — see `MineDatePanelCellOptions.onPanelSaved`. */
  onPanelSaved: (day: string) => void;
  style: StyleProp;
  testID?: string;
}): React.ReactElement {
  const tokens = useTokens();
  const styles = cellStyles(tokens);
  const [open, setOpen] = useState(false);
  // `.tasks-date-clear:hover` (app.css:6945) — the self half; see this
  // file's own `clearButton` note on why the ancestor-hover opacity reveal
  // is not reproduced.
  const [clearHovered, setClearHovered] = useState(false);
  const empty = props.value === '';
  const said = empty ? '' : props.editing.formatDue(props.value);
  // ⚠️ ASKED OF THE VALUE ON SCREEN, NOT OF THE WIRE'S CHIP — see
  // `MineRowEditing.isDueOverdue`.
  const overdue = !empty && props.editing.isDueOverdue(props.value, props.done);
  const at = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  // ⚠️ THE HOST'S CELL WHOLE, OR THIS FILE'S — never half of each. See
  // `MineRowEditing.renderDatePanelCell`: a host with the product's own
  // schedule panel draws the words, the ✕ and the anchor the panel hangs off
  // in ONE element it owns, because nothing portable can measure a viewport.
  // Everything it needs is already computed above, so it re-derives nothing.
  if (props.editing.renderDatePanelCell !== undefined) {
    return (
      // ⚠️ NO `testID` ON THE CELL ITSELF WHEN THE HOST DRAWS ONE — found by
      // review, 2026-09-10. The host's node wears this same id (it is what
      // `-open`, `-said` and `-clear` are derived from), and two nodes under
      // one id make `getByTestId` THROW rather than fail a comparison. The
      // gridcell is still the gridcell; only the label moved inside it.
      <View dataSet={{ mineListColumn: 'due' }} role="gridcell" style={props.style}>
        {props.editing.renderDatePanelCell({
          value: props.value,
          said,
          overdue,
          done: props.done,
          accessibilityLabel: props.vocabulary.dueField ?? '',
          addLabel: props.vocabulary.addDueDate ?? '',
          clearLabel: props.vocabulary.clearDate ?? '',
          onClear: () => props.onCommit(''),
          onPanelSaved: props.onPanelSaved,
          testID: props.testID,
        })}
      </View>
    );
  }

  return (
    <View dataSet={{ mineListColumn: 'due' }} role="gridcell" style={props.style} testID={props.testID}>
      <View style={styles.dueBox}>
        {!open && (
          <Pressable
            role="button"
            // `date-field.blade.php:64-65` — the accessible name of an EMPTY
            // cell is the invitation, of a filled one the field; the title is
            // the exact day where there is one, the invitation where there is
            // not.
            accessibilityLabel={empty ? props.vocabulary.addDueDate ?? '' : props.vocabulary.dueField ?? ''}
            title={empty ? props.vocabulary.addDueDate ?? '' : props.value}
            onPress={() => setOpen(true)}
            style={(state) => [styles.dueLabelButton, state.hovered && styles.dueLabelButtonHover]}
            testID={at('open')}
          >
            {empty ? (
              <Text style={styles.dueEmptyGlyph}>{props.icon(GLYPH.dueEmpty)}</Text>
            ) : (
              <Text style={[styles.dueSaid, overdue && styles.dueOverdue]} numberOfLines={1}>
                {said !== '' ? said : props.value}
              </Text>
            )}
          </Pressable>
        )}

        {props.editing.renderDateInput({
          value: props.value,
          open,
          accessibilityLabel: props.vocabulary.dueField ?? '',
          onCommit: (next) => {
            setOpen(false);
            props.onCommit(next);
          },
          onDismiss: () => setOpen(false),
          testID: at('input'),
        })}

        {/* `date-field.blade.php:78-83` — hidden outright while there is no
            date, because "a cross next to an em dash is a button that does
            nothing". Blade also fades it in on hover only; Tier A has no
            hover channel here, so it is simply present. */}
        {!empty && (
          <Pressable
            role="button"
            accessibilityLabel={props.vocabulary.clearDate ?? ''}
            title={props.vocabulary.clearDate ?? ''}
            onPress={() => props.onCommit('')}
            onHoverIn={() => setClearHovered(true)}
            onHoverOut={() => setClearHovered(false)}
            style={[styles.clearButton, clearHovered && styles.clearButtonHover]}
            testID={at('clear')}
          >
            <Text style={[styles.clearGlyph, clearHovered && styles.clearGlyphHover]}>{props.icon(GLYPH.clear)}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

function priorityToneStyle(styles: ReturnType<typeof cellStyles>, tone: 'urgent' | 'high' | 'low'): Style {
  if (tone === 'urgent') return styles.priorityUrgent;
  if (tone === 'high') return styles.priorityHigh;

  return styles.priorityPlain;
}

function priorityToneTextStyle(styles: ReturnType<typeof cellStyles>, tone: 'urgent' | 'high' | 'low'): Style {
  if (tone === 'urgent') return styles.priorityUrgentText;
  if (tone === 'high') return styles.priorityHighText;

  return styles.priorityPlainText;
}

function rowStyles(tokens: ReturnType<typeof useTokens>, textScale = 1) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      borderBottomWidth: 1,
      borderColor: tokens.line,
      paddingVertical: 8,
      minHeight: 36,
    },
    // ⚠️ THE ROW CARRIES THE PANEL'S STACKING, NOT THE PANEL. Every
    // react-native-web `View` here is `position: relative; z-index: 0`, so a
    // row is its own stacking context and the `zIndex: 25` a picker sets on
    // its own panel is scoped INSIDE this row — every later row paints over
    // it regardless. Found in a browser against the live page:
    // `elementFromPoint` at an open priority panel's centre returned the row
    // beneath, so its options were unreadable AND unclickable. Raising the
    // row is what actually lifts the panel out from under its siblings.
    rowRaised: {
      zIndex: 30,
    },
    // `app.css`'s own `tasks-row-flash-{ok,bad}` keyframes — see this file's
    // own top docblock on why this is a solid tint rather than a fade.
    flashSaved: {
      backgroundColor: tokens['forest-tint'],
    },
    flashRefused: {
      backgroundColor: tokens['brick-tint'],
    },
    // `.is-outbox-pending` (`app-offline.css:99-103`) — 1px dashed `--faint`,
    // offset inward, `.25rem` radius.
    //
    // ⚠️ AN OUTLINE AND NOT A BORDER, WHICH IS THAT RULE'S OWN CHOICE AND
    // ALSO A LAYOUT ONE. Its comment: "a dashed outline rather than a colour
    // swap… an outline reads as provisional without claiming an error, and
    // survives on a card, a list row and a sub-task row alike". A border here
    // would ALSO move every row it appeared on by a pixel, which is the one
    // thing a marker that comes and goes under the reader must not do.
    // `packages/ui/style.ts` refuses the `outline` SHORTHAND ("use
    // borderColor, or leave focus to the platform") and takes the four long
    // hands, which `SettingsTabStrip.tsx` already ships.
    //
    // ⚠️ DISCLOSED, NOT SILENT: THIS SITS ON THE SAME NODE `tabIndex={0}`
    // DOES, a few lines below. This row is a plain `View`, not a `Pressable`
    // — it carries no `data-piju-pressable`, so `resources/css/piju-ui.css`'s
    // central ring never targets it regardless, pending or not — but the
    // outline properties are the same four longhands that ring is drawn
    // from, and they are unconditional here: whether or not this exact node
    // ever gains a route to that ring later, a pending row shows the
    // identical dashed rectangle focused or not, so tabbing onto one changes
    // nothing a reader can see. `MineTimelineBar.tsx`'s own `overdueRing`/
    // `criticalRing` are the cleaner case of the same trade, on an actual
    // `Pressable` that DOES carry the attribute: there, the inline outline
    // wins outright and the accent ring never paints at all while the state
    // holds. Both are accepted here as the same kind of legitimate,
    // non-focus use of `outline` — a marker that must survive independently
    // of whatever the keyboard is doing — rather than left for a reader to
    // rediscover as a silent gap.
    pending: {
      outlineStyle: 'dashed',
      outlineWidth: 1,
      outlineColor: tokens.faint,
      outlineOffset: -1,
      borderRadius: 4,
    },
    // ⚠️ NEW, STAGE 2B ROUND 2 — `app.css:857`'s row wash: `tr:hover {
    // background: var(--surface-2) }`. Driven by `hovered`, set from the
    // row's own `onPointerEnter`/`onPointerLeave` — see this file's own top
    // docblock on both.
    rowHover: {
      backgroundColor: tokens['surface-2'],
    },
    // `app.css:5164-5169`'s `.tasks-row:focus-visible { outline: 2px solid
    // var(--accent); outline-offset: -2px }`. `outline` is a REFUSED style
    // property in `@piju/ui` (`packages/ui/style.ts`'s own denylist: "use
    // borderColor, or leave focus to the platform") — this draws a real
    // border instead, on all four sides so it reads as a ring rather than a
    // stray underline, at a CONSTANT width (2, matching Blade's own) so nothing
    // shifts when it appears; `styles.row`'s own 1px bottom separator is a
    // DIFFERENT key (`borderBottomWidth`) and this simply outranks it there,
    // the same "later entry in the style array wins per key" rule `flashSaved`/
    // `pending` already rely on.
    //
    // ⚠️ TRIGGERED BY `toolsFocused`, NOT BY THE ROW ITSELF TAKING FOCUS —
    // Blade's row is `tabindex="0" role="button"` (`list-row.blade.php:181`)
    // and this one is not, yet: nothing on this round's own build list makes
    // the row itself a keyboard target (see this file's own docblock on
    // `is-cursor` for the related, larger gap). `toolsFocused` — set by the
    // tools cluster's own buttons — is the closest signal available today:
    // "something inside this row has focus," which is what a sighted keyboard
    // user tabbing through it actually needs to see.
    rowFocused: {
      borderTopWidth: 2,
      borderRightWidth: 2,
      borderBottomWidth: 2,
      borderLeftWidth: 2,
      borderColor: tokens.accent,
    },
    // `app.css:12121-12122`'s `is-picked` wash — `.tasks-row.is-picked > td {
    // background: var(--accent-tint) }` across the WHOLE row, not only the
    // tiny select box (`selectBoxChecked`, below) this file drew until this
    // pass.
    rowPicked: {
      backgroundColor: tokens['accent-tint'],
    },
    // `.tasks-row.is-picked > td:first-child { box-shadow: inset .18rem 0 0
    // var(--accent) }` — `boxShadow` is a REFUSED style property in
    // `@piju/ui` (`packages/ui/style.ts`: "use shadowColor / shadowOffset /
    // shadowOpacity / shadowRadius / elevation"), and none of those four draw
    // an INSET mark at all — React Native's shadow is always cast OUTWARD.
    // A left border is the closest portable stand-in for a bar down the first
    // cell's inside edge; unlike Blade's `box-shadow` it DOES occupy layout
    // space, a small, disclosed trade for a state a bulk-select mode already
    // expects to look different.
    mainCellPicked: {
      borderLeftWidth: 2.88,
      borderLeftColor: tokens.accent,
    },
    // `.tasks-source-link` sits between the name and the chips; the wrapper is
    // Tier A's, the anchor inside it is Tier B's (`renderSourceLink`).
    sourceLink: {
      flexDirection: 'row',
      alignItems: 'center',
      flexShrink: 0,
    },
    // `list-row.blade.php:188`'s `.tasks-cell-main` — the flex row is this
    // div, never the cell itself: flexing the cell took it out of table
    // layout (the header stayed 277px while the cell measured 83). Here that
    // is `mineColumnWeight('title')` — the same weight `MineColumnHead`
    // resolves the name heading to — applied on the OUTER row rather than a
    // `<td>` that does not exist.
    mainCell: {
      flexGrow: mineColumnWeight('title', textScale),
      flexBasis: 0,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      // Centre the 18px completion control on the section's 16px chevron.
      paddingLeft: 1,
      paddingRight: 8,
    },
    // The picking box — `list-row.blade.php:197`'s `.tasks-row-select`, which
    // stands where the grip does, so the name never shifts between modes.
    selectBox: {
      width: 14,
      height: 14,
      borderRadius: 3,
      borderWidth: 1,
      borderColor: tokens['line-strong'],
      alignItems: 'center',
      justifyContent: 'center',
    },
    selectBoxChecked: {
      backgroundColor: tokens.accent,
      borderColor: tokens.accent,
    },
    // ⚠️ 17.6, WHICH IS `1.1rem` — the width `app.css:8102-8105` gives
    // `.tasks-section-grip-gap`, `:7084` gives `.tasks-section-grip` and
    // `:8087` gives the ROW's `.tasks-grip`. All three are the same gutter on
    // purpose: the twisty, the tick and the name of a heading have to start at
    // the same x as the twisty, the tick and the title of every row beneath
    // it. React had 16 here and 14 on the row, so the two columns were three
    // pixels apart from each other and both a pixel and a half off Blade —
    // visible as a heading whose chevron does not line up with its rows'.
    // (This file's own was the 14.)
    gripGap: {
      width: 17.6,
    },
    // ⚠️ NEW, STAGE 2B ROUND 2 — THE REAL HANDLE. `.tasks-grip`
    // (`app.css:11440-11448`): same 17.6px gutter as the gap above so
    // swapping the two never shifts the twisty/tick/name after it, `.7rem`
    // (11.2) glyph, `--faint`. No `cursor` (a `View`, not a `Pressable` —
    // `cursor` is a REFUSED style property in `@piju/ui` regardless, and this
    // element carries no press of its own; the drag itself is `rowDrag.ts`'s).
    grip: {
      width: 17.6,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // `opacity`, never `display` — `MineSectionHead.tsx`'s own grip keeps the
    // same rule: hidden but still hit-testable, because a finger arrives
    // without ever having hovered.
    gripHidden: {
      opacity: 0,
    },
    // `app.css:11557-11566`: "40, the product's coarse minimum. It sat at 32
    // — set here, AFTER the sweep that gives every other icon control 40, so
    // this rule was what the grip actually got." 40, not `MineSectionHead
    // .tsx`'s OWN 32 — a section's grip and a row's grip are two different
    // measured rules in the Blade, not one.
    gripCoarse: {
      minWidth: 40,
      minHeight: 40,
    },
    gripGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      color: tokens.faint,
      textAlign: 'center',
    },
    twisty: {
      width: 18,
      height: 18,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // `.tasks-twisty:hover, :focus-visible` (app.css:8345-8346).
    twistyHover: {
      backgroundColor: tokens['surface-2'],
    },
    twistyGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      color: tokens.faint,
    },
    twistyGlyphHover: {
      color: tokens.ink,
    },
    // `.tasks-check` (app.css) — the 18px rounded square used for completion.
    checkbox: {
      width: 18,
      height: 18,
      borderRadius: 6,
      borderWidth: 1.5,
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    // `.tasks-check:checked` (app.css:616-621) — border and fill both go to `--forest`.
    checkboxChecked: {
      borderColor: tokens.forest,
      backgroundColor: tokens.forest,
    },
    // The checked tick — see this file's own docblock on `GLYPH.checkTick`
    // for why this is an FA glyph rather than `.tasks-check:checked::after`'s
    // own CSS-art mark.
    checkboxTick: {
      fontFamily: tokens['font-sans'],
      fontSize: 9,
      color: tokens.surface,
    },
    // Base face for the open-sub-tasks glyph — colour comes from `priorityTick()`
    // (or `muted` with no priority), applied inline where the checkbox draws it.
    checkboxGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      lineHeight: 12,
      color: tokens.muted,
    },
    doneGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.forest,
    },
    nestedArrow: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      color: tokens.faint,
      marginRight: 2,
    },
    titleLine: {
      flexDirection: 'row',
      alignItems: 'center',
      // ⚠️ `flexGrow: 1` OR THE ROW SHRINKS TO ITS CONTENT — STILL TRUE,
      // REVISED FOR STAGE 2B ROUND 2. Measured in a browser against the
      // Blade page, same task and same viewport: Blade drew the title input
      // 212px wide inside a 411px cell, this drew it 146px inside 399 — so
      // "Open this one — it has sub-tasks" read as "Open this one — it has
      // s". The cause was never the INPUT growing too little; it was this
      // LINE not growing at all, which is a react-native-web `View`'s
      // default and not what a table cell wants. This still fixes that:
      // `titleLine` keeps `flexGrow: 1` so the row's slack collects here
      // rather than vanishing.
      //
      // ⚠️ WHAT CHANGED: THE INPUT ITSELF NO LONGER GROWS. `flexGrow: 1` used
      // to sit on `editableTitle` too, which is a DIFFERENT bug this same
      // shape was hiding — a title of two words filled the whole line
      // regardless of length, the exact "click landed in a text field that
      // happened to be under the row" trap `app.css:5845-5852` describes
      // avoiding. `editableTitle` now sizes to its own text
      // (`sizesToContent`, `packages/ui/primitives.tsx:823-844`) and only
      // `flexShrink: 1` + `minWidth: 0` — it concedes width back to this
      // line when the text is longer than the column, exactly as `.tasks-
      // inline-title`'s own `flex: 0 1 auto` does, and otherwise sizes to the
      // words. The two fixes are independent and both still needed: this
      // line growing is what gives the row its slack, the input not growing
      // is what stops it from claiming all of it regardless of text length.
      //
      // ⚠️ AND REVISED AGAIN, 2026-09-10: THE SLACK IS THE CLUSTER'S NOW, NOT
      // THIS LINE'S. `flexGrow: 1` here collected every free pixel in the
      // cell, so the sub-count, the repeat chip, the blocked chip, the
      // promoted parent and the static section glyph were all pushed to the
      // far right and read as a second column — which `app.css:5926-5949`
      // refuses outright, and which Blade avoids by growing NOTHING and
      // pinning only the tool cluster with `margin-inline-start: auto`. So
      // this line sizes to its own content like everything else on the row,
      // and `styles.tools` carries the push. The measurement above still
      // holds: the title is 212px because it sizes to its words, not because
      // anything around it grows.
      flexShrink: 1,
      minWidth: 0,
      gap: 4,
    },
    // `.tasks-kind-icon` (`app.css:12742-12747`) for an APPROVAL —
    // `--accent-deep`. A milestone's own `--gold` is `kindGlyphMilestone`,
    // below, layered on top: both kinds used to share this one style outright
    // (so a milestone diamond drew accent-deep, the approval stamp's own
    // colour, by coincidence) until this pass.
    kindGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      color: tokens['accent-deep'],
    },
    kindGlyphMilestone: {
      color: tokens.gold,
    },
    sharedGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      color: tokens.faint,
      marginLeft: 4.8,
    },
    // `.tasks-section-pick.is-static` (app.css:8120-8169) — the STATIC
    // variant's own override: `opacity: 1` always ("a fact does not appear
    // on hover" — that rule's own comment), `.72rem` (11.52), `--faint`
    // (its `:hover` rule keeps `--faint` too, unlike the editable picker's
    // `--accent` — nothing here reacts to the pointer).
    sectionPickGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      color: tokens.faint,
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      color: tokens.ink,
      flexShrink: 1,
    },
    // `.tasks-inline-title` — blends into the row until pressed, so it wears
    // no background of its own at rest, the same "words, not a box" choice
    // `date-field.blade.php`'s read-only branch makes. The border/padding
    // half of that (`app.css:5817-5883`'s underline and `.18rem .3rem`) now
    // lives in `MineEditableText`'s own `styles.inlineUnderline` instead —
    // shared with every OTHER caller of that function, not restated here.
    //
    // ⚠️ NO `flexGrow` ANY MORE — see `styles.titleLine`'s own comment on
    // why, and why `flexShrink: 1, minWidth: 0` is what is left: the box
    // sizes to its own text (`sizesToContent`, passed as a prop, not a
    // style — RN has no name for the CSS property it maps to) and gives
    // width back to the line when the text runs past the column.
    editableTitle: {
      flexShrink: 1,
      minWidth: 0,
      backgroundColor: 'transparent',
    },
    titleDone: {
      color: tokens.faint,
      textDecorationLine: 'line-through',
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: tokens['surface-2'],
      borderWidth: 1,
      borderColor: tokens.line,
      borderRadius: 999,
      paddingHorizontal: 6,
      paddingVertical: 1,
    },
    // `.tasks-chip--blocked` (`app.css:7488-7493`) — layered on `chip`/
    // `chipText` above, not a replacement for them: everything but the
    // colour (shape, border width, radius, padding) is the same neutral pill
    // every other fact chip on this row draws.
    chipBlocked: {
      // ⚠️ `.tasks-chip`'s OWN `gap: .25rem` (`app.css:764`), which this file's
      // `chip` above never carried — every other chip on this row fakes it with
      // a literal space inside a single `Text`. This one cannot: splitting the
      // glyph and the count into two `Text` siblings is what gives
      // `web/completeToggle.ts` a `[data-blocked-count]` whose `textContent`
      // is the number alone, and a bare `{' '}` between two siblings is a
      // string outside a `Text`, which React Native refuses outright.
      // `MineCard.tsx` draws the same chip the same way, with `gap: 4` on its
      // own `chip`.
      gap: 4,
      backgroundColor: tokens['brick-tint'],
      borderColor: tokens['brick-tint'],
    },
    chipTextBlocked: {
      color: tokens.brick,
    },
    // ⚠️ THE PROMOTED-PARENT CHIP HAS A CAP — `app.css:8297-8303`'s
    // `.tasks-row-parent` caps at `max-width: 40%` with `min-width: 0`, and
    // `stage2b-explore-rowchrome.md` notes the same: letting it size uncapped
    // pushes the subtask name it is annotating off screen. `flexShrink: 1`
    // and `minWidth: 0` allow `numberOfLines={1}` on the inner text to
    // truncate with ellipsis rather than squeezing the title line to 0 width.
    chipPromoted: {
      maxWidth: '40%',
      minWidth: 0,
      flexShrink: 1,
    },
    chipTextPromoted: {
      flexShrink: 1,
    },
    // ⚠️ `display: 'none'` ON PURPOSE, NEVER OMITTED FROM THE TREE — the
    // repeat/blocked chips are rendered-but-hidden, matching Blade's own
    // `hidden` attribute (a real, present node) rather than Tier A's usual
    // "absent when not applicable" shape. See this file's own docblock.
    hiddenChip: {
      display: 'none',
    },
    chipText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.5,
      fontWeight: 700,
      color: tokens.muted,
    },
    // ⚠️ NEW, STAGE 2B ROUND 2 — `.tasks-disclose`/`.tasks-subcount`
    // (`app.css:7868-7898`), NOT `.tasks-chip`. A sign, never a second thing
    // claiming to open the branch (`list-row.blade.php:333-338`'s own
    // comment) — no pill, no border, no background, `--faint`, `.7rem`
    // (11.2). Used for both the top-level row's own sub-count and a child
    // row's nested-count sign, which share the identical Blade rule.
    disclose: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 3.2,
      paddingHorizontal: 4.8,
    },
    discloseText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      color: tokens.faint,
    },
    // Beside a pending row's title: the disclose sign's quiet type, so the
    // marker reads without competing with the name.
    pendingText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      color: tokens.muted,
      marginLeft: 6,
      flexShrink: 0,
    },
    heldBack: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      color: tokens.accent,
      marginLeft: 8,
      flexShrink: 0,
    },
    // ⚠️ NEW, STAGE 2B ROUND 2 — `.tasks-row-tools` (`app.css:5976-5983` for
    // the wrapper, in-flow here rather than pulled out and absolutely
    // positioned — see this file's own comment where the cluster is drawn
    // for why). `.15rem` (2.4) gap between the picker/open/⋯, matching
    // Blade's own.
    tools: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2.4,
      flexShrink: 0,
      // ⚠️ THE CLUSTER IS PUSHED, THE LINE NO LONGER GROWS — and that pairing
      // is the fix. `titleLine` used to collect ALL the cell's slack, so every
      // chip after it (the sub-count, the repeat, the blocked count, the
      // promoted parent, the static section glyph) was pushed to the far right
      // and read as a second column. `app.css:5926-5949` refuses that in so
      // many words: the chips belong beside the name they are about. Blade
      // grows nothing and pins the cluster with `margin-inline-start: auto`
      // (`:6009`); this is that, said in React. Found by review, 2026-09-10.
      marginLeft: 'auto',
    },
    // `opacity`, never `display` — same reason `gripHidden` gives: a button
    // hidden this way is still tabbable, which is what lets a keyboard
    // reader reach it and reveal the cluster via `toolsFocused` at all.
    toolsHidden: {
      opacity: 0,
    },
    // A fine pointer: over the title's tail at the cell's right edge, so the
    // hidden cluster takes no width from the title at rest (owner, 2026-10-12).
    // A coarse pointer keeps it in the flow — always shown, it would hide the tail.
    toolsOverlay: {
      position: 'absolute',
      right: 8,
      top: 0,
      bottom: 0,
      paddingLeft: 4,
    },
    // `.tasks-open`/`.tasks-rowmenu` (`app.css:8212-8221`, `:12160-12176`) —
    // one shared box for both buttons in this cluster, the same trade
    // `MineSectionHead.tsx`'s own `menuButton` makes for its `+`/⋯ pair.
    // 22px is `.tasks-rowmenu`'s own explicit `24px` less the row's tighter
    // gap; close enough to `.tasks-open`'s padding-derived box (`.15rem
    // .3rem` around a `.72rem` glyph) that one size serves both without
    // either one visibly changing size when the row's tools swap which glyph
    // is showing.
    toolButton: {
      width: 22,
      height: 22,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 7,
    },
    // `.tasks-rowmenu:hover` (`app.css:12190-12194`) — `--surface-2`
    // background, `--ink` glyph; `.tasks-open:hover` only tints the glyph
    // (`app.css:8243`, `--accent`), which this shared style does not
    // reproduce separately — a background on hover for BOTH buttons, the
    // simpler of the two Blade rules, chosen so one press-state style still
    // serves the pair. Driven by `Pressable`'s own `state.hovered`, not this
    // file's row-level `hovered` — a button's own hover, not the row's.
    toolButtonHot: {
      backgroundColor: tokens['surface-2'],
    },
    // `app.css:11429-11436`'s coarse-pointer sweep — `.tasks-open`/`.tasks-
    // rowmenu` are both named in it, 40×40 like every other icon control.
    toolButtonCoarse: {
      minWidth: 40,
      minHeight: 40,
    },
    toolGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      color: tokens.faint,
    },
    // ⚠️ NEW, STAGE 2B ROUND 2 — `.tasks-inline`/`.tasks-inline-title`'s
    // shared "editable control" treatment (`app.css:5817-5840`): a
    // transparent 1px bottom hairline at rest, `.18rem .3rem` (2.88 / 4.8)
    // padding restored (this file had dropped it to 0 on every editable
    // control it draws directly). Applied inside `MineEditableText` itself,
    // so every caller — the title, a text/number custom field — gets it for
    // free; `MineInlinePicker`-drawn controls (priority, assignee, the
    // section picker, a select-type field) are `.tasks-inline` in Blade too
    // but are that file's own surface, not this one's, and are not touched
    // here — see this file's own report.
    inlineUnderline: {
      borderBottomWidth: 1,
      borderBottomColor: 'transparent',
      paddingVertical: 2.88,
      paddingHorizontal: 4.8,
    },
    // ⚠️ HOVER AND FOCUS DRAW THE SAME LINE, per Blade's own comment
    // (`app.css:5833-5836`): two colours would be a distinction between "you
    // could edit this" and "you are editing this" that the caret and the
    // highlight already make. This is FOCUS only — see `MineEditableText`'s
    // own comment on why hover has no route here.
    inlineUnderlineActive: {
      borderBottomColor: tokens.accent,
    },
  });
}

function cellStyles(tokens: ReturnType<typeof useTokens>) {
  return StyleSheet.create({
    cell: {
      minWidth: 0,
      paddingHorizontal: 8,
      justifyContent: 'center',
    },
    labelsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 4,
    },
    assigneeCell: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    collaboratorsCell: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      justifyContent: 'space-between',
    },
    collaboratorsList: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      flexWrap: 'wrap',
    },
    collaboratorAvatarWrap: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    collaboratorAddWrap: {
      marginLeft: 'auto',
    },
    collaboratorAddHidden: {
      opacity: 0,
    },
    collaboratorInfoGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 16,
      color: tokens.faint,
      padding: 4,
    },
    visibilityCell: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    visibilityGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      color: tokens.faint,
    },
    // `.tasks-assign-none` (app.css:6203-6211) — 1.25rem (20px) box, .95rem
    // (15.2px) glyph, `--faint`. Fixed-width so a named row's 20px `Avatar`
    // and an unassigned row's glyph start the name at the same x.
    assignNoneGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 15.2,
      width: 20,
      textAlign: 'center',
      color: tokens.faint,
    },
    // `.tasks-date.is-empty .tasks-date-label` (app.css:6084) — `--faint`.
    dueEmptyGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.faint,
    },
    // `.tasks-date` (app.css:6047-6057) — `display: inline-flex; align-items:
    // center; gap: .2rem; max-width: 100%`, and `min-width: 0` because "a
    // native date input's intrinsic width is 'dd/mm/yyyy' plus the browser's
    // calendar button, and a flex box defaults to `min-width: auto`".
    dueBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3.2,
      maxWidth: '100%',
      minWidth: 0,
    },
    // `.tasks-date-label` (app.css:6059-6076) — `.1rem .3rem` padding pulled
    // back by `margin-left: -.3rem`, a transparent bottom rule that turns
    // `--accent` on hover (no hover channel here), `.78rem`.
    dueLabelButton: {
      paddingVertical: 1.6,
      paddingHorizontal: 4.8,
      marginLeft: -4.8,
      borderBottomWidth: 1,
      borderColor: 'transparent',
      minWidth: 0,
      flexShrink: 1,
    },
    // `button.tasks-date-label:hover` (app.css:6433) — self-only, the
    // Pressable's own border.
    dueLabelButtonHover: {
      borderColor: tokens.accent,
    },
    dueSaid: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.ink,
      flexShrink: 1,
    },
    mutedText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      color: tokens.faint,
    },
    plainText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.ink,
      flexShrink: 1,
    },
    // `.tasks-inline`/`.tasks-field-input` — the row's own compact text
    // control, shared by the due-date box and every text/number/date custom
    // field.
    editableField: {
      minHeight: 22,
      minWidth: 60,
      flexShrink: 1,
      paddingVertical: 2,
      paddingHorizontal: 6,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    // ⚠️ OPACITY-REVEAL NOT REPRODUCED — DISCLOSED, NOT SILENT (this file's
    // own prior note, restated). `.tasks-date:hover .tasks-date-clear`
    // (app.css:6943-6944) hides this at rest on a fine pointer; `MineDueCell`
    // takes no `pointerIsCoarse` prop (unlike `MineListRow`'s own row-level
    // one), so there is no signal here to keep it shown on touch the way
    // Blade's own coarse-pointer branch does — hiding it unconditionally
    // would leave a touch reader with no way to clear a date at all. Only
    // the self-hover tint below is restored.
    clearButton: {
      width: 18,
      height: 18,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 9,
    },
    // `.tasks-date-clear:hover` (app.css:6945).
    clearButtonHover: {
      backgroundColor: tokens['brick-tint'],
    },
    clearGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      color: tokens.faint,
    },
    clearGlyphHover: {
      color: tokens.brick,
    },
    // `.tasks-date.is-overdue .tasks-date-label` (app.css:6084) — brick and
    // bold, layered onto `plainText` rather than a chip's own colours; see
    // the 'due' branch below for why this cell is plain text at all.
    dueOverdue: {
      color: tokens.brick,
      fontWeight: 700,
    },
    priorityChip: {
      alignSelf: 'flex-start',
      borderWidth: 1,
      borderRadius: 999,
      paddingHorizontal: 7,
      paddingVertical: 1.5,
    },
    priorityUrgent: { backgroundColor: tokens['brick-tint'], borderColor: 'transparent' },
    priorityHigh: { backgroundColor: tokens['gold-tint'], borderColor: 'transparent' },
    priorityPlain: { backgroundColor: tokens['surface-2'], borderColor: tokens.line },
    priorityUrgentText: { color: tokens.brick },
    priorityHighText: { color: tokens.gold },
    priorityPlainText: { color: tokens.muted },
    chipText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      fontWeight: 700,
    },
  });
}
