/**
 * The section heading's own ⋯ menu — the Tier A twin of `list-sections.js`'s
 * hand-built floating panel (`:975-1213`), for `/mine`'s stage 2.
 *
 * ⚠️ SCOPE WAS "ONLY THE ITEMS LIVE ON `/mine`" — the stage-2 map's own §6 —
 * AND "Duplicate section" IS NOW DRAWN, STILL UNDER THAT RULE. It is dead on
 * `/mine` and stays dead there: `MyTasksController` never sets
 * `duplicateSpaces`, so the wire's own key is `null`, `canDuplicate` is
 * false, and this file offers no row — byte for byte the behaviour
 * `list-sections.js`'s own `menuItems()` has (`if (duplicateModal)` — the
 * modal is `null` on that page). What changed is that a BOARD does set it,
 * and this menu is the one a flipped `/spaces/{space}` will draw. The column
 * panel's "Manage fields" footer remains a different component's territory.
 *
 * ⚠️ AND IT IS A CHEVRON, NOT AN ACT — `list-sections.js:803-808`'s own
 * words, ported rather than re-decided: *"'Duplicate section' on its own
 * reads as 'make a copy of this, here'; that the copy can go to ANOTHER
 * space, or to one that does not exist yet, was a fact you could only learn
 * by opening the dialog and noticing a picker. The destinations are rows now,
 * so the menu says out loud what the act can do."* The three rows are
 * `duplicate:here`, `duplicate:space` and `duplicate:new`, in that order.
 *
 * ⚠️ "IN ANOTHER SPACE…" IS DRAWN ONLY WHERE THERE IS ANOTHER SPACE —
 * `list-sections.js:895-901`'s own gate on `otherBoardValue() !== null`:
 * *"a row that opened a dialog which cannot do what the row says is worse
 * than no row."* `hasOtherSpace` is that answer, computed by the caller off
 * the same destination list the dialog's picker draws, never off anything
 * else. The row below it never has that problem — a space that does not
 * exist yet is always available.
 *
 * ⚠️ ALWAYS THE "SWAP THE PANEL, DRAW A BACK ROW" SHAPE — vanilla's OTHER
 * shape, never this one. `list-sections.js:866-946` draws a submenu two ways:
 * a flyout BESIDE the panel via `window.TasksMenu.submenuPosition()`, or —
 * "otherwise (phone sheet, or no `web/menu/row.ts`)" — rows swapped into the
 * same panel with a "Back" row on top. `submenuPosition()`/`isSheet()` belong
 * to `web/menu/row.ts`, a different vanilla module the stage-2 map's own §7
 * names as "a different module's territory" and out of scope here — so
 * `canFlyOut()` is always false for this port, which under vanilla's OWN
 * branching is precisely the condition that draws the swap shape. This is
 * not an approximation of Blade; it is the one of Blade's two documented
 * shapes that matches what this file actually has.
 *
 * ⚠️ THE WHOLE ARRANGEMENT SURFACE IS GATED ON `canArrange` — `AGENTS.md`'s
 * own instruction for this page, restated by `list-sections.js:322-335`'s own
 * comment: "CAN THIS READER ARRANGE THIS PAGE'S OWN SPACE… NOT
 * `window.TASKS_CAN_EDIT`… My tasks deliberately declares no page-wide edit
 * right." Rename, Add section, WIP limit, fold-sub-tasks-in-section, fold-all
 * -sections and Delete all disappear when it is false. Hide/show empty
 * sections is the one row that does not — a `localStorage`-only view
 * preference, the same "not a permission" argument `list-sections.js`'s own
 * top-of-file docblock makes for the fold — so it is drawn regardless,
 * without a separator (there being nothing dangerous left to separate it
 * from). See this file's caller, `MineSectionHead.tsx`, for the one further
 * gate this menu itself does not apply: the whole ⋯ trigger is offered only
 * on a REAL section (`list.blade.php:946-956`'s own `$canEdit &&
 * $isRealSection`), never on the unsectioned bucket or a derived bucket.
 *
 * ⚠️ LETTER SHORTCUTS ARE ROOT-LEVEL ONLY, AND ONLY FOR A ROW THIS VIEW
 * ACTUALLY DRAWS — `list-sections.js:560-568`'s own comment: "lettering
 * [the submenus'] rows as well would be seven more keys for acts nobody
 * arrives looking for." A press is resolved by searching the CURRENT view's
 * own item list for a matching `shortcutToken`, the same rule
 * `data-section-key` enforces by only existing on a rendered row — an
 * unoffered action (Delete, on a heading `canArrange` has hidden it from) has
 * no key to answer to.
 *
 * ⚠️ NO GLOBAL LISTENER, AND SO NO `isTyping()` GUARD TO PORT. Vanilla's
 * keyboard handling lives on `document`, catching every keystroke anywhere on
 * the page while its `menu` variable is truthy — which is why it needs
 * `isTyping(event.target)` to keep `R` a letter inside the rename field
 * (`:2172-2266`, `:2246-2266`). Tier A has no `document`
 * (`TierAStaysPortableTest` refuses the literal); every handler here is a
 * `Pressable.onKeyDown` scoped to THIS panel's own rows, so a keystroke typed
 * into the sibling rename field never reaches these handlers at all — the
 * same outcome vanilla's guard exists to produce, arrived at by construction
 * rather than by a check.
 *
 * ⚠️ NO OUTSIDE-CLICK OR RESIZE/SCROLL DISMISSAL — the same disclosed gap
 * `MineInlinePicker.tsx`'s own docblock already carries for the identical
 * reason: no `document` to listen on. A caller closes this by pressing the ⋯
 * trigger again, choosing a row, or Escape.
 *
 * ⚠️ POSITIONING AND STACKING ARE THE CALLER'S, not this file's — this
 * component draws the panel's own contents and assumes it is already placed
 * (`position: 'absolute'`, anchored to the trigger) by `MineSectionHead.tsx`.
 * See that file's own docblock on the raised-row requirement every floating
 * panel in this list carries (`MineLabelMenu.tsx`'s `onOpenChange` precedent).
 *
 * ⚠️ `tabIndex` IS EXPLICIT ON EVERY ROW — STAGE 6 FIX ROUND, THE IDENTICAL
 * PRE-EXISTING DEFECT `MineColumnMenu.tsx` SHIPPED WITH, FOUND CHECKING THIS
 * FILE FOR THE SAME SHAPE. The one `<Pressable role="menuitem">` below never
 * named a `tabIndex`, so react-native-web filled it with `disabled ? -1 : 0`
 * (`node_modules/react-native-web/dist/exports/Pressable/index.js:118-132`)
 * — since no row here is ever `disabled`, every row was `0`, a natural Tab
 * stop, and a keyboard reader tabbed through them one at a time instead of
 * arrowing through with the roving `itemRefs` machinery already built below.
 * `activeIndex` tracks whichever row last received REAL focus — the mount/
 * view-change effect and the ArrowUp/ArrowDown branch both already call
 * `.focus()`, which fires a native `focus` event same as any other, so
 * `onFocus` alone keeps it in sync with no further wiring. `MineSortPanel
 * .tsx`'s own "Add sort" menu (ported FROM `MineColumnMenu.tsx`'s shape, by
 * its own comment) already carries the identical fix and is the precedent
 * both files now follow.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

/** A focusable handle — never the DOM type itself, see `TierAStaysPortableTest`. */
type FocusHandle = { focus: () => void };

type MineSectionMenuView = 'root' | 'add' | 'duplicate' | 'wip' | 'subtasks' | 'sections';

/**
 * Which destination row was pressed — `list-sections.js:2059-2062`'s own
 * `action.slice('duplicate:'.length)`, the argument its `openDuplicate()`
 * takes. `'here'` is that file's own documented fallback for a caller that
 * names nothing.
 */
export type MineSectionDuplicateWhere = 'here' | 'space' | 'new';

/** One `[1,2,3,5,8]` choice, or "No limit" — already translated by the caller, see this file's own docblock and `MineSectionHeadProps.wipChoices`. */
export interface MineSectionMenuWipChoice {
  /** `null` is "No limit" — `POST /sections/{id}/limit`'s own `{limit: number|null}`. */
  value: number | null;
  label: string;
}

/** Every sentence this menu draws, already resolved — Tier A calls no translator of its own. */
export interface MineSectionMenuLabels {
  /** `js.section_actions` — the panel's own accessible name. */
  menu: string;
  rename: string;
  /** `js.add_section` — the row that opens the add submenu. */
  addSection: string;
  addBefore: string;
  addAfter: string;
  /** `js.duplicate_section` — the row that opens the duplicate submenu. */
  duplicateSection: string;
  /** `js.duplicate_here` ("In this space"). */
  duplicateHere: string;
  /** `js.duplicate_to_space` ("In another space…") — drawn only when `hasOtherSpace`. */
  duplicateToSpace: string;
  /** `js.duplicate_to_new` ("In a new space…"). */
  duplicateToNew: string;
  /** `js.section_wip` — the row that opens the WIP submenu. */
  wip: string;
  /** `js.section_subtasks` — the row that opens the fold-sub-tasks submenu. */
  subtasks: string;
  /** `js.section_sections` — the row that opens the fold-all-sections submenu. */
  sections: string;
  expandAll: string;
  collapseAll: string;
  hideEmptySections: string;
  showEmptySections: string;
  deleteSection: string;
  back: string;
}

/**
 * The WIP submenu's own numeric choices, `list-sections.js:345`'s own
 * `WIP_CHOICES` — "the numbers people actually run columns at, and few
 * enough to be a list rather than a search." A caller builds
 * `MineSectionHeadProps.wipChoices` from these (each through `t('wip_n',
 * {count})`) plus its own leading `{value: null, label: t('wip_none')}` —
 * this file draws whatever list it is handed and does not invent the numbers
 * itself, so one importer of this constant is the only place they are typed.
 */
export const MINE_WIP_CHOICE_VALUES: readonly number[] = [1, 2, 3, 5, 8];

export interface MineSectionMenuProps {
  /** Gates every row except hide/show empty — see this file's own docblock. */
  canArrange: boolean;
  hideEmpty: boolean;
  /** `[{value: null, label: wip_none}, {value: 1, label: wip_n(1)}, …]` — see `MineSectionHeadProps.wipChoices`'s own docblock for why the caller, not this file, builds it. */
  wipChoices: MineSectionMenuWipChoice[];
  /**
   * Whether this page draws a "Duplicate section" dialog at all —
   * `list-sections.js:817`'s own `if (duplicateModal)`, which is the presence
   * of `#tasks-duplicate-section` in the document. On the wire that is
   * `duplicateSpaces !== null`, NEVER `duplicateSpaces.length > 0`: see
   * `MineScreen::duplicateDestinations()` and `list.blade.php:1186-1202` for
   * the defect that distinction was written to close.
   */
  canDuplicate: boolean;
  /**
   * Whether there is a board to copy INTO other than the one being read —
   * `list-sections.js`'s own `otherBoardValue() !== null`. Gates the "In
   * another space…" row alone; "In this space" and "In a new space…" are
   * always offered where `canDuplicate` holds.
   */
  hasOtherSpace: boolean;
  labels: MineSectionMenuLabels;
  icon: (glyph: string) => React.ReactNode;
  /** Closes the WHOLE panel — every terminal row calls this after its own action, exactly as `list-sections.js`'s own `closeMenu()` calls do. */
  onClose: () => void;
  onRename: () => void;
  onAddSection: (before: boolean) => void;
  /** Opens the duplicate dialog already answering the row that was pressed — `list-sections.js:1744-1751`'s own rule ("opening on 'this space' after a press of 'In another space…' would make the row a lie"). */
  onDuplicate: (where: MineSectionDuplicateWhere) => void;
  onSetWipLimit: (limit: number | null) => void;
  onFoldSubtasksInSection: (open: boolean) => void;
  onFoldAllSections: (open: boolean) => void;
  onToggleHideEmpty: () => void;
  onDeleteSection: () => void;
  testID?: string;
}

const GLYPH = {
  rename: 'fas fa-pen',
  add: 'fas fa-bars',
  addBefore: 'fas fa-arrow-up',
  addAfter: 'fas fa-arrow-down',
  // `list-sections.js:820` for the root row and `:894` for "In this space" —
  // the SAME glyph on both, which is what Blade draws; `:906` and `:913` for
  // the other two. Read out of the module, never chosen on meaning.
  duplicate: 'fas fa-clone',
  duplicateHere: 'fas fa-clone',
  duplicateToSpace: 'fas fa-right-left',
  duplicateToNew: 'fas fa-plus',
  wip: 'fas fa-layer-group',
  wipNone: 'fas fa-infinity',
  subtasks: 'fas fa-diagram-project',
  sections: 'fas fa-list',
  expandAll: 'fas fa-angles-down',
  collapseAll: 'fas fa-angles-up',
  eye: 'fas fa-eye',
  eyeSlash: 'fas fa-eye-slash',
  delete: 'fas fa-trash',
  back: 'fas fa-chevron-left',
  more: 'fas fa-chevron-right',
};

interface MenuItem {
  key: string;
  label: string;
  glyph: string;
  danger?: boolean;
  shortcutToken?: string;
  hasSubmenu?: boolean;
  /** A submenu row switches `view`; a terminal row runs its act and closes — see this file's own docblock. */
  activate: () => void;
}

export function MineSectionMenu(props: MineSectionMenuProps): React.ReactElement {
  const tokens = useTokens();
  const [view, setView] = useState<MineSectionMenuView>('root');
  const itemRefs = useRef<Array<FocusHandle | null>>([]);
  // Which row is the roving tab stop — see this file's own top docblock
  // ("`tabIndex` IS EXPLICIT ON EVERY ROW"). Reset to `0` on every `view`
  // change, beside the identical mount/view effect below.
  const [activeIndex, setActiveIndex] = useState(0);

  const styles = StyleSheet.create({
    // `.tasks-menu` (app.css:12428-12452) — the CSS-only properties
    // (max-height/overflow clamping against the viewport, box-shadow's two
    // layers) are the CALLER's box (`MineSectionHead.tsx` positions this
    // panel); this file draws only what is inside it.
    panel: {
      minWidth: 232,
      maxWidth: 280,
      paddingVertical: 5,
      paddingHorizontal: 5,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 0.16,
      shadowRadius: 34,
    },
    item: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      width: '100%',
      paddingVertical: 8,
      paddingHorizontal: 9,
      borderRadius: 7,
    },
    // `.tasks-menu-item:hover, :focus` (app.css:13013-13017) — one
    // background for both; the roving-focus wiring already drove it from
    // `state.focused` (keyboard), `state.hovered` (mouse) was missing.
    itemFocused: {
      backgroundColor: tokens['surface-2'],
    },
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      width: 16,
      textAlign: 'center',
      color: tokens.muted,
    },
    glyphDanger: {
      color: tokens.brick,
    },
    label: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.5,
      color: tokens.ink,
    },
    labelDanger: {
      color: tokens.brick,
    },
    more: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      color: tokens.muted,
    },
    key: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.5,
      color: tokens.muted,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 4,
      paddingHorizontal: 5,
      paddingVertical: 1,
      minWidth: 18,
      textAlign: 'center',
      backgroundColor: tokens['surface-2'],
    },
    keyDanger: {
      borderColor: tokens.brick,
      color: tokens.brick,
      backgroundColor: 'transparent',
    },
    separator: {
      height: 1,
      marginVertical: 5,
      marginHorizontal: 4,
      backgroundColor: tokens.line,
    },
  });

  // `focusFirst` is unconditional in every vanilla path that changes the open
  // view — `openMenu()`, both `openSubmenu()` calls (click and key alike) and
  // the "back" row's `showMenu()` all end in `focusMenu()`. Firing on every
  // `view` change (mount included) reproduces that without tracking which
  // path caused it.
  useEffect(() => {
    setActiveIndex(0);
    itemRefs.current[0]?.focus();
  }, [view]);

  function items(): MenuItem[] {
    if (view === 'add') {
      return [
        { key: 'back', label: props.labels.back, glyph: GLYPH.back, activate: () => setView('root') },
        { key: 'before', label: props.labels.addBefore, glyph: GLYPH.addBefore, activate: () => { props.onAddSection(true); props.onClose(); } },
        { key: 'after', label: props.labels.addAfter, glyph: GLYPH.addAfter, activate: () => { props.onAddSection(false); props.onClose(); } },
      ];
    }

    if (view === 'duplicate') {
      const where: MenuItem[] = [
        { key: 'back', label: props.labels.back, glyph: GLYPH.back, activate: () => setView('root') },
        { key: 'duplicate:here', label: props.labels.duplicateHere, glyph: GLYPH.duplicateHere, activate: () => { props.onDuplicate('here'); props.onClose(); } },
      ];

      // ⚠️ ONLY WHERE THERE IS ANOTHER SPACE TO NAME — see this file's own
      // docblock, and `list-sections.js:895-901`'s comment it quotes.
      if (props.hasOtherSpace) {
        where.push({ key: 'duplicate:space', label: props.labels.duplicateToSpace, glyph: GLYPH.duplicateToSpace, activate: () => { props.onDuplicate('space'); props.onClose(); } });
      }

      where.push({ key: 'duplicate:new', label: props.labels.duplicateToNew, glyph: GLYPH.duplicateToNew, activate: () => { props.onDuplicate('new'); props.onClose(); } });

      return where;
    }

    if (view === 'wip') {
      return [
        { key: 'back', label: props.labels.back, glyph: GLYPH.back, activate: () => setView('root') },
        ...props.wipChoices.map((choice, at) => ({
          key: `wip:${at}`,
          label: choice.label,
          glyph: choice.value === null ? GLYPH.wipNone : GLYPH.wip,
          activate: () => { props.onSetWipLimit(choice.value); props.onClose(); },
        })),
      ];
    }

    if (view === 'subtasks' || view === 'sections') {
      const onFold = view === 'subtasks' ? props.onFoldSubtasksInSection : props.onFoldAllSections;

      return [
        { key: 'back', label: props.labels.back, glyph: GLYPH.back, activate: () => setView('root') },
        { key: 'expand', label: props.labels.expandAll, glyph: GLYPH.expandAll, activate: () => { onFold(true); props.onClose(); } },
        { key: 'collapse', label: props.labels.collapseAll, glyph: GLYPH.collapseAll, activate: () => { onFold(false); props.onClose(); } },
      ];
    }

    const root: MenuItem[] = [];

    if (props.canArrange) {
      // ⚠️ CLOSE FIRST, RENAME SECOND — `list-sections.js`'s own `'rename'`
      // branch order (`closeMenu(); name.focus(); name.select();`), and the
      // order is load-bearing here too: `MineSectionHead.tsx`'s own `onClose`
      // refocuses the ⋯ trigger (an improvement over vanilla, whose
      // `closeMenu()` refocuses nothing — only its OWN `Escape` handler
      // does). Calling `onRename` after `onClose` lets the field's more
      // specific focus win; the other order was measured putting focus back
      // on the trigger button an instant after it reached the field.
      root.push({ key: 'rename', label: props.labels.rename, glyph: GLYPH.rename, shortcutToken: 'R', activate: () => { props.onClose(); props.onRename(); } });
      root.push({ key: 'add', label: props.labels.addSection, glyph: GLYPH.add, shortcutToken: 'A', hasSubmenu: true, activate: () => setView('add') });

      // ⚠️ BETWEEN "Add section" AND "Set a limit", AND LETTERED `D` —
      // `list-sections.js:810-826`'s own position in `menuItems()` and its
      // own `SHORTCUTS` entry (`:572`). Both read off that file rather than
      // chosen: a root-level letter exists here for exactly the five acts
      // vanilla letters, and this is the third of them.
      if (props.canDuplicate) {
        root.push({ key: 'duplicate', label: props.labels.duplicateSection, glyph: GLYPH.duplicate, shortcutToken: 'D', hasSubmenu: true, activate: () => setView('duplicate') });
      }

      root.push({ key: 'wip', label: props.labels.wip, glyph: GLYPH.wip, hasSubmenu: true, activate: () => setView('wip') });
      root.push({ key: 'subtasks', label: props.labels.subtasks, glyph: GLYPH.subtasks, hasSubmenu: true, activate: () => setView('subtasks') });
      root.push({ key: 'sections', label: props.labels.sections, glyph: GLYPH.sections, hasSubmenu: true, activate: () => setView('sections') });
    }

    // ⚠️ SURVIVES `canArrange` — see this file's own docblock.
    root.push({
      key: 'hide-empty',
      label: props.hideEmpty ? props.labels.showEmptySections : props.labels.hideEmptySections,
      glyph: props.hideEmpty ? GLYPH.eye : GLYPH.eyeSlash,
      shortcutToken: 'H',
      activate: () => { props.onToggleHideEmpty(); props.onClose(); },
    });

    if (props.canArrange) {
      root.push({ key: 'delete', label: props.labels.deleteSection, glyph: GLYPH.delete, danger: true, shortcutToken: 'Backspace', activate: () => { props.onDeleteSection(); props.onClose(); } });
    }

    return root;
  }

  const rows = items();
  // Where vanilla's own `.tasks-menu-separator` sits — between the last
  // survivor (hide/show empty) and Delete. Never modelled as a `MenuItem`: it
  // is not a row `ArrowUp`/`ArrowDown` ever lands on, so folding it into the
  // same array would misalign every index this file computes from it.
  //
  // ⚠️ NOT ALSO GATED ON `canArrange` HERE, AND MEASURED RATHER THAN ASSUMED:
  // mutating this condition to drop that check left every `canArrange: false`
  // test green. `items()` is the one and only place a `'delete'`-keyed row is
  // ever pushed, and it does that behind the identical `canArrange` check —
  // so a row for this to match against exists if and only if `canArrange` is
  // already true, and restating the same guard here was dead weight rather
  // than a second layer of safety.
  const separatorBeforeKey = view === 'root' ? 'delete' : null;

  function onKeyDown(event: { key: string; preventDefault: () => void }, index: number): void {
    if (event.key === 'Escape') {
      event.preventDefault();

      if (view === 'root') {
        props.onClose();
      } else {
        setView('root');
      }

      return;
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();

      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const next = (index + delta + rows.length) % rows.length;

      setActiveIndex(next);
      itemRefs.current[next]?.focus();

      return;
    }

    if (event.key === 'ArrowRight') {
      const row = rows[index];

      if (row?.hasSubmenu === true) {
        event.preventDefault();
        row.activate();
      }

      return;
    }

    if (event.key === 'ArrowLeft' && view !== 'root') {
      event.preventDefault();
      setView('root');

      return;
    }

    // Root-level letter shortcuts only, and only against a row THIS view
    // rendered — see this file's own docblock.
    if (view === 'root') {
      const hit = rows.find((row) => row.shortcutToken === event.key);

      if (hit !== undefined) {
        event.preventDefault();
        hit.activate();
      }
    }
  }

  return (
    <View role="menu" accessibilityLabel={props.labels.menu} style={styles.panel} testID={props.testID}>
      {rows.map((row, index) => (
        <React.Fragment key={row.key}>
          {row.key === separatorBeforeKey && <View style={styles.separator} aria-hidden testID={props.testID === undefined ? undefined : `${props.testID}-separator`} />}
          <Pressable
            ref={(node) => {
              itemRefs.current[index] = node;
            }}
            role="menuitem"
            accessibilityLabel={row.label}
            aria-haspopup={row.hasSubmenu === true ? 'true' : undefined}
            tabIndex={index === activeIndex ? 0 : -1}
            onFocus={() => setActiveIndex(index)}
            onPress={row.activate}
            onKeyDown={(event) => onKeyDown(event, index)}
            style={(state) => [styles.item, (state.focused || state.hovered) && styles.itemFocused]}
            testID={props.testID === undefined ? undefined : `${props.testID}-item-${row.key}`}
          >
            <Text style={[styles.glyph, row.danger === true && styles.glyphDanger]}>{props.icon(row.glyph)}</Text>
            <Text style={[styles.label, row.danger === true && styles.labelDanger]} numberOfLines={1}>
              {row.label}
            </Text>
            {row.hasSubmenu === true && <Text style={styles.more}>{props.icon(GLYPH.more)}</Text>}
            {row.shortcutToken !== undefined && (
              <Text style={[styles.key, row.danger === true && styles.keyDanger]} aria-hidden>
                {row.shortcutToken}
              </Text>
            )}
          </Pressable>
        </React.Fragment>
      ))}
    </View>
  );
}
