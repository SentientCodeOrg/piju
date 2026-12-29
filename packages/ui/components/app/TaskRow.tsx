/**
 * One task, drawn the way `search.blade.php:308-368`'s `<tr class="tasks-row
 * tasks-table--stack">` draws it — the row vocabulary five later pages
 * (Home/8, Notes/7, My tasks/11, the board/12, the drawer/10) share so none of
 * them writes a second one. See `<SCRATCH>/search-props-contract.md` §4.3.
 *
 * ⚠️ TIER A, AND THE ROW'S OWN MARKUP IS A CONTRACT, NOT A STYLE CHOICE. §5.5
 * of that file states it exactly: **the row node carries `data-task-id`,
 * `data-task-type` and `data-can-edit`, and nothing else — no class, no
 * `data-task-title`, no `data-inline`, no `title` attribute** — and the ⋯
 * carries `data-row-menu` + `data-row-menu-for`.
 *
 * ⚠️ AND A FOURTH, `data-done`, WHICH §5.5 DID NOT HAVE AND HAD TO GROW.
 * `web/menu/row.ts`'s `stateOf()` read completion off the CLASS `is-done`, and a
 * Tier A row has no class at all — so every task on /search answered
 * `done: false`: a completed one was offered "Mark complete", POSTed
 * `/items/{id}/complete` to a task that already was, and could not be reopened
 * from this page by any route. The rule §5.5 was really making is "no class,
 * because a class is a style" — an attribute is the identity, which is why
 * `data-can-edit` was already one. That module now prefers the attribute and
 * falls back to the class, so no Blade row changes. `web/menu/row.ts`'s
 * `menuTargetOf()` walks up from the ⋯ looking for `[data-task-id="{id}"]`,
 * which is an attribute match that works regardless of what else is on the
 * node.
 *
 * ⚠️ AND THE WRITE-BACK HALF THIS PARAGRAPH GUARDED AGAINST IS DELETED, WHICH
 * DOES NOT MAKE THE RULE STALE. `syncViews()` and `markGone()` were
 * `resources/js/app/task-drawer.js`'s (`:8011` and `:7811` — `git show
 * 7347e24c:resources/js/app/task-drawer.js`), not `web/menu/row.ts`'s, and
 * they looked for `[data-task-title]`, `[data-inline="title"]` and a `title`
 * attribute on the row itself; their absence here is what kept that file from
 * reaching inside a node React owns. Round 5 (2026-09-18) deleted it, so
 * nothing patches a row's text from outside any more — a rename arrives as
 * props, through `TaskPanelHost.tsx:1208`'s `tasks:task-updated` and the
 * screen's own re-ask. The markup rule is unchanged all the same: it is what
 * makes `/search`'s row legible to `web/menu/row.ts` (live, 5,870 lines) and
 * to nothing else. `TaskRow.test.tsx` asserts every clause of it on the real
 * DOM.
 *
 * ⚠️ `data-can-edit` IS THE STRING `'1'` OR `'0'`, NEVER A BOOLEAN.
 * `@piju/ui`'s `dataSet` takes `Record<string, string | number>` and
 * `web/menu/row.ts` reads `declared === '1'` — a boolean here would compare
 * false against a `data-can-edit="true"` string forever.
 *
 * ⚠️ NO NESTED `Pressable`. `@piju/ui`'s `Pressable` renders a `<div role
 * tabIndex="0">` whose own `onPress` wrapper hands the caller no event object
 * (see `packages/ui/primitives.tsx`'s own note on `Text.onPress`), so there is
 * no way to `stopPropagation()` a click on a menu button nested inside an
 * "open the drawer" `Pressable` — the way `SpaceCard.tsx` nests nothing either
 * (only its bare name is a `Pressable`; the card itself is a plain `View`).
 * The row here is the same shape: a plain `View` carrying the markup
 * contract, with the OPEN surface and the ⋯ as two SIBLING `Pressable`s rather
 * than one nested inside the other — which also reproduces Blade's own two
 * tab stops (the `<tr tabindex="0">` and the `<button>` inside it) without the
 * nesting hazard.
 *
 * ⚠️ THE ⋯ OWNS ITS OWN PRESS, AND THIS FILE ARGUED THE OPPOSITE FIRST. The
 * argument was that `web/menu/row.ts` already owns the click on `[data-row-menu]`
 * — a document-level delegated listener, attribute-anchored — so a second
 * React handler on the same button would be the double owner `Flyout.tsx`'s
 * docblock warns against. The reasoning was right about this repository and
 * wrong about the library underneath it: **react-native-web's
 * `PressResponder.onClick` calls `event.stopPropagation()` unconditionally**
 * for any non-disabled `Pressable`
 * (`modules/usePressEvents/PressResponder.js:310`), *before* it decides
 * whether an `onPress` even exists. So no click inside any `@piju/ui`
 * `Pressable` can reach a `document`-level listener, and the menu could not
 * open. Measured on the running page: the press arrives at `document` in the
 * CAPTURE phase (1) and never in the bubble phase (0), and no panel is
 * appended.
 *
 * The bridge is therefore inverted — React owns the press and calls the
 * module's own opener, which is the shape `window.TasksDrawer.close` already
 * has. `onRowMenu` hands the caller the id and nothing else; `web/seams.ts`'s
 * `openRowMenu()` is what reaches `window.TasksMenu.openMenu`. There is still
 * exactly one owner of this press — it is simply this component now, and the
 * `dataSet` stays because `data-row-menu-for` is how the CONTAINER finds this
 * button to measure it.
 *
 * ⚠️ `useWindowDimensions()` IS CALLED HERE, PER ROW — not hoisted to a
 * parent the way `FileGrid` hoists `useBreakpoint()` for its own list.
 * `FileRow.tsx`'s own docblock explains why THAT list hoists it (uncapped,
 * `SpaceFileLister::CEILING`) and why `ActivityRow`/`TrashRow` do not
 * (bounded lists). `SearchProps.tasks` is "already capped at 100" — bounded,
 * the same shape `ActivityRow` is — so this follows `ActivityRow`'s own
 * precedent (`useBreakpoint()` called directly inside it) rather than
 * `FileGrid`'s. `TaskRowProps` has no prop for a caller-supplied breakpoint —
 * the contract's own §4.3 lists the props exhaustively and none of them is
 * one — so inventing one was rejected in favour of the precedent the
 * codebase already has for a row exactly this shape.
 *
 * ⚠️ `layout: 'card'` IS TYPED, NOT YET DRAWN DIFFERENTLY. Search only ever
 * asks for the default (`.tasks-table--stack` row); the board's card geometry
 * is `card.blade.php`, which is outside this batch's reading list (page 12
 * owns it). Accepting the prop now — rather than omitting it — is what saves
 * page 12 from a second row component; it renders identically to `'row'`
 * until that page gives it its own layout. Recorded, not silently invented.
 *
 * Shared content preserves supplied priority, board, approval and custom-field
 * facts. Counts and recurrence remain optional legacy fields for richer board
 * renderers; this adapter does not invent untranslated count sentences.
 *
 * ⚠️ `AvatarShape` DOES NOT EXIST ANYWHERE IN THE TREE. The contract's §4.3
 * names it as `TaskRowPerson.face`'s type and never defines it — `grep -rn
 * "AvatarShape"` before this file found nothing. Defined here, once, as the
 * three fields `Avatar.tsx` actually takes (`initials`, `avatar`, `team`),
 * because that is the shape a caller needs to hand this row a face at all.
 * Reported rather than guessed at a route or renamed.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Avatar, type AvatarProps } from '@piju/ui/components/app/Avatar';
import { type LabelChipShape } from '@piju/ui/components/app/LabelChip';
import { type DateChipShape } from '@piju/ui/components/app/DateChip';

import { TaskRowContent } from '@piju/ui/components/app/task/TaskRowContent';

/** The 640px step `.tasks-table--stack` (app.css:10864) steps at. */
const STACK_WIDTH = 640;

export type TaskKind = 'task' | 'milestone' | 'approval';

/** See this file's own docblock: not named anywhere the contract can point to: defined here from what `Avatar` actually takes. */
export type AvatarShape = Pick<AvatarProps, 'initials' | 'avatar' | 'team'>;

export interface TaskRowPerson {
  name: string;
  /** ⚠️ OPTIONAL. Search prints a NAME (`search.blade.php:333`); the board draws a disc. */
  face?: AvatarShape | null;
}

export interface TaskRowTask {
  id: number;
  title: string;
  /** `Task::kind()`. Decides the leading glyph: diamond / stamp / none. */
  kind: TaskKind;
  /** The kind glyph's accessible name; `null` for an ordinary task, which draws no glyph. */
  kindLabel: string | null;
  done: boolean;
  /** The green check's accessible name. `null` when `!done`. */
  doneLabel: string | null;
  labels: LabelChipShape[];
  /** ⚠️ `null` MEANS UNASSIGNED — never a pre-filled "Unassigned" string. */
  assignee: TaskRowPerson | null;
  due: DateChipShape | null;
  /** Blade's `data-can-edit`. Decides what the row menu offers, never what the server allows. */
  canEdit: boolean;

  // ⚠️ EVERYTHING BELOW IS OPTIONAL AND IS `undefined` ON /search. See this
  // file's own docblock — typed for pages 8/11/12, not drawn here.
  priority?: { label: string; tone: 'urgent' | 'high' | 'medium' | 'low' } | null;
  spaceChip?: { label: string; href: string | null } | null;
  subtasks?: { done: number; total: number } | null;
  /** `on_boards` — `card.blade.php:148`. */
  boards?: number | null;
  /** Open blockers — `card.blade.php:314`. */
  blocked?: number | null;
  /** `card.blade.php:297`. */
  repeats?: boolean;
  /** `card.blade.php:188`, `data-fact="approval"`. */
  approval?: { label: string; tone: 'pending' | 'approved' | 'declined' } | null;
  /** `TaskFieldService::colouredAnswers()` — `card.blade.php:224`. */
  fields?: Array<{ label: string; color: string | null }>;
}

export interface TaskRowProps {
  task: TaskRowTask;
  /** The word on the ⋯. `null` draws no menu button at all. */
  menuLabel: string | null;
  /** `__('app.unassigned')`, passed down rather than re-imported. */
  unassignedLabel: string;
  icon: (glyph: string) => React.ReactNode;
  /** The row press. The caller decides what it means — a drawer here, a drawer on the board, a navigation on `/t/{id}`. */
  onOpen: (task: TaskRowTask) => void;
  /**
   * The ⋯ press. See this file's own docblock: the vanilla menu cannot hear a
   * press inside a `Pressable`, so the row hands the id up and the container
   * calls `openRowMenu()`.
   *
   * ⚠️ THE ID, AND NOT A RECT. A Tier A component has no portable way to
   * measure itself in VIEWPORT coordinates — `@piju/ui`'s `onLayout` is
   * explicit that its `x`/`y` are relative to the PARENT and that "a caller
   * wanting viewport coordinates is asking a Tier B question and must not ask
   * it here" — and `onLayout` fires on resize rather than on press anyway. So
   * the container measures `[data-row-menu-for="{id}"]` itself, which is what
   * that attribute is now for.
   *
   * ⚠️ REQUIRED, NOT OPTIONAL. An optional callback here is a ⋯ that draws and
   * does nothing, which is the exact defect this prop exists to fix; a caller
   * with no menu passes `menuLabel: null` and no button is drawn at all.
   */
  onRowMenu: (id: number) => void;
  /** ⚠️ OPTIONAL. Search's row is `.tasks-table--stack`; the board's is a card. See this file's own docblock. */
  layout?: 'row' | 'card';
  /**
   * A PREFIX, not a full id — `SearchView` passes the one literal
   * `"search-task"` for every row on the page, and this file appends `-{id}`
   * for the row itself and `-{part}-{id}` for its named parts, which is what
   * produces §4.7's exact `search-task-{id}` / `search-task-title-{id}` /
   * `search-task-labels-{id}` / `search-task-assignee-{id}` /
   * `search-task-due-{id}` / `search-task-menu-{id}`.
   */
  testID?: string;
}

export function TaskRow(props: TaskRowProps): React.ReactElement {
  const tokens = useTokens();
  const { task } = props;
  const { width } = useWindowDimensions();
  const stacked = width <= STACK_WIDTH;
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}-${task.id}`);
  const rootTestID = props.testID === undefined ? undefined : `${props.testID}-${task.id}`;
  // ⚠️ FOR THE HOVER STYLE FUNCTION CANNOT REACH: the ⋯'s own glyph colour.
  const [menuHovered, setMenuHovered] = useState(false);

  const styles = StyleSheet.create({
    root: {
      flexDirection: stacked ? 'column' : 'row',
      alignItems: stacked ? 'stretch' : 'center',
      gap: stacked ? 4.8 : 0,
      paddingVertical: stacked ? 9.6 : 10.4,
      paddingHorizontal: stacked ? 9.6 : 14.4,
      borderBottomWidth: 1,
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    open: {
      flex: 1,
      minWidth: 0,
      flexDirection: stacked ? 'column' : 'row',
      alignItems: stacked ? 'stretch' : 'center',
      gap: stacked ? 3.2 : 0,
    },
    menu: {
      flexGrow: 0,
      flexShrink: 0,
      alignSelf: stacked ? 'flex-end' : 'center',
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 7,
      backgroundColor: 'transparent',
    },
    menuGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      color: tokens.faint,
    },
    // `.tasks-rowmenu:hover` (`app.css:12681`) — see `NoteRow.tsx`'s own note
    // on the same class and the same `opacity` omission.
    menuHovered: {
      backgroundColor: tokens['surface-2'],
    },
    menuGlyphHovered: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      color: tokens.ink,
    },
  });


  return (
    <View
      style={styles.root}
      dataSet={{
        // ⚠️ THE MARK THAT REPLACES THE CLASS. `web/menu/row.ts`'s MENU_TARGETS
        // pairs a class with `[data-task-id]` on every other branch, and a
        // Tier A row has no class to pair — so right-click and long-press
        // resolved to nothing until this attribute existed. It is empty on
        // purpose: it says "this node is a task row", nothing more.
        taskRow: '',
        taskId: String(task.id),
        taskType: task.kind,
        canEdit: task.canEdit ? '1' : '0',
        // ⚠️ THE STRING, LIKE `canEdit` — `web/menu/row.ts` compares
        // `declaredDone === '1'`, and `@piju/ui`'s `dataSet` takes
        // `Record<string, string | number>`. See this file's own docblock.
        done: task.done ? '1' : '0',
      }}
      testID={rootTestID}
    >
      <Pressable style={styles.open} onPress={() => props.onOpen(task)}>
        <TaskRowContent task={{ ...task, readOnly: !task.canEdit, board: task.spaceChip?.label, facts: [
          ...(task.approval ? [{ label: task.approval.label }] : []), ...(task.fields ?? []),
        ] }} layout="table" stacked={stacked} labels={{ unassigned: props.unassignedLabel }} icon={props.icon} part={part}
          assigneeFace={task.assignee?.face ? <Avatar {...task.assignee.face} size={20} /> : undefined} />
      </Pressable>

      {props.menuLabel !== null && (
        <Pressable
          style={({ hovered }) => [styles.menu, hovered && styles.menuHovered]}
          dataSet={{ rowMenu: '', rowMenuFor: String(task.id) }}
          accessibilityLabel={props.menuLabel}
          title={props.menuLabel}
          onPress={() => props.onRowMenu(task.id)}
          onHoverIn={() => setMenuHovered(true)}
          onHoverOut={() => setMenuHovered(false)}
          testID={part('menu')}
        >
          <Text style={menuHovered ? styles.menuGlyphHovered : styles.menuGlyph}>{props.icon('fas fa-ellipsis')}</Text>
        </Pressable>
      )}
    </View>
  );
}
