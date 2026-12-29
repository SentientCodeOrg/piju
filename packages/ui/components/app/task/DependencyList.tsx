/**
 * The task drawer's dependency lists — `blocked_by` and `blocking`, each a
 * flat array of `{id, title, open}` per the frozen vocabulary
 * (`<SCRATCH>/p10-vocabulary.ts`'s own `DependencyLink`, unchanged here down
 * to the field names). One of page 10's five new section families.
 *
 * ⚠️ TIER A. `@piju/ui` and tokens only. Every string this file draws is
 * either a plain title (something somebody typed, never markdown, never
 * a rendered fragment — no rendering hole to dig here) or a flat label handed down.
 *
 * ⚠️ "AN ADD CALLBACK", NOT A SEARCH PICKER. The brief's own wording for this
 * family is narrower than `Comments`/`Merge`: `onAdd(direction)` is the
 * whole of it. Finding a task to link is a live, cross-space, debounced
 * search (the same shape `TaskDialogs.tsx`'s own `MergeDialog` builds for
 * merging, because that family's brief explicitly asked for the dialog) —
 * this file does not repeat that build for a family the brief did not ask
 * for one on. The container owns whatever picker `onAdd` opens.
 *
 * ⚠️ `open: false` READS AS DONE, NOT AS GONE. Nothing in the frozen shape
 * says a dependency has been deleted out from under the task — `open` is
 * `Task::done`'s own opposite (`TaskDependencyService::linksFor()`, per the
 * explorer survey), so a closed dependency still draws as a real link, only
 * struck through, the same distinction `ActivityRow.tsx`'s own
 * `subject.gone` vs `subject.done` docblock draws for a different list.
 * There is no "gone" flag on `DependencyLink` at all — if the server can
 * produce one, it is not on the wire this file was given.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

/** Unchanged from the frozen `DependencyLink` — same field names, same types. */
export interface DependencyLinkItem {
  id: number;
  title: string;
  open: boolean;
}

export type DependencyDirection = 'blocked_by' | 'blocking';

export interface DependencyListLabels {
  /** `app.dependency_blocked_by` — "Blocked by". */
  blockedByHeading: string;
  /** `app.dependency_blocking` — "Blocking". */
  blockingHeading: string;
  /** `app.dependency_add` — the ⊕ trigger's accessible name, shared by both sections. */
  add: string;
  /** `app.dependency_remove` — the ✕'s accessible name. */
  remove: string;
  /** Drawn under a heading whose own list is empty. `null` draws nothing. */
  emptyBlockedBy: string | null;
  emptyBlocking: string | null;
  /**
   * ⚠️ THE SENTENCE UNDER EACH HEADING — `app.blocked_by_hint` ("This task
   * waits for these: finish them first.") and `app.blocking_hint` ("These
   * tasks wait for this one: finish it and they are free to start."),
   * `task-detail.blade.php:1036-1038`/`:1081-1083`. Without them the two
   * headings are "Blocked by" and "Blocking" over two identical lists of
   * titles, and which direction is which is left to be worked out.
   *
   * ⚠️ DRAWN ONLY OVER A NON-EMPTY LIST, which is `task-drawer.js:1647`/`:1651`
   * (`hint.hidden = !rows.length`): a sentence explaining an order that has
   * nothing in it is noise.
   *
   * Optional — `undefined` draws no hint, which is what every caller written
   * before them gets.
   */
  blockedByHint?: string;
  blockingHint?: string;
}

export interface DependencyListProps {
  blocked_by: DependencyLinkItem[];
  blocking: DependencyLinkItem[];
  labels: DependencyListLabels;
  icon: (glyph: string) => React.ReactNode;
  onOpen: (id: number) => void;
  onRemove: (id: number, direction: DependencyDirection) => void;
  onAdd: (direction: DependencyDirection) => void;
  /**
   * ⚠️ NEW. Which direction's inline add-popover is open, if any —
   * `TaskDetailView`'s own local `openPopover`, narrowed the same way
   * `BoardsRow`'s `openSectionBoardId` already is; needed here only for the
   * stacking-context lift (this file's own `styles.section`/`addWrap`
   * zIndex pair) — see `TaskDetailView.tsx`'s own top docblock on the
   * hazard. `null`/`undefined` (every caller before this batch) lifts
   * nothing.
   */
  openAddDirection?: DependencyDirection | null;
  /**
   * ⚠️ NEW. The inline add-popover's own content for one direction,
   * rendered right after that direction's "+" —
   * `task-detail.blade.php:1044-1066`'s own `tasks-drawer-depends-pick`.
   * This file stays "an add callback, not a search picker" (see this
   * file's own top docblock): `TaskDetailView` builds the popover from its
   * own local `PopoverField`/`PopoverList` and the candidates the
   * container fetched; this prop only says WHERE it goes. `undefined`
   * (every caller before this batch, including this file's own test suite)
   * renders nothing extra.
   */
  renderAdd?: (direction: DependencyDirection) => React.ReactNode;
  /**
   * ⚠️ FIXER ROUND — `task-drawer.js:1619`/`:1653` hide the whole "add a
   * blocker" trigger for a reader who may not edit (`el('tasks-drawer-depends
   * -open').hidden = !canEdit`), and `fillDependencyList()`'s own `removable`
   * argument is what draws — or withholds — a ✕ per row.
   *
   * ⚠️ THE VANILLA IS ASYMMETRIC AND THIS STAYS SYMMETRIC, DELIBERATELY.
   * `fillDependencyList(el('blocking'), waiting, false)` passes `removable:
   * false` UNCONDITIONALLY for "blocking" — "ONLY THE WAITING FOR HALF IS
   * EDITABLE" per this file's own docblock, because cutting somebody else's
   * blocker is a change made from THEIR task. The container this batch built
   * (`Task.tsx`'s `onPickDependency`/`onRemoveDependency`) already reaches
   * the OTHER task's own endpoint to add or remove a "blocking" link — a
   * working, deliberate widening past the vanilla's own restriction, not an
   * accident this fixer round undoes. So both directions are gated the same
   * way here: hidden for a reader who may not edit, shown for one who may,
   * rather than reintroducing the vanilla's read-only "blocking" half on top
   * of a permission fix that was never about removing that capability.
   */
  viewerCanEdit: boolean;
  testID?: string;
}

export function DependencyList(props: DependencyListProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    root: {
      gap: 16,
    },
    section: {
      gap: 6,
      // ⚠️ NEW — the stacking-context hazard `TaskDetailView.tsx`'s own top
      // docblock names: this file now opens a popover of its own, so its
      // section needs the same lift over whatever comes after it (the
      // OTHER direction's own section, then History/Time below).
      position: 'relative',
      zIndex: 0,
    },
    sectionAbove: {
      zIndex: 30,
    },
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    // ⚠️ NEW — wraps JUST the "+", the anchor `PopoverField`'s own
    // `top: '100%'` positions against; a small local repeat of the SAME fix
    // rather than lifting the whole `head` row, since the popover must
    // anchor to the button, not to the (often much wider) heading beside it.
    addWrap: {
      position: 'relative',
      zIndex: 0,
    },
    addWrapAbove: {
      zIndex: 30,
    },
    heading: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      fontWeight: 700,
      color: tokens.muted,
      textTransform: 'uppercase',
      letterSpacing: 0.48,
    },
    // `.tasks-drawer-hint` — the sentence under a heading that says which way
    // round the list runs.
    // `.tasks-depends-item > .fas`: a `.85rem` box at `.74rem`, `--accent`,
    // turning `--forest` on a row whose task is finished.
    stateGlyph: {
      flexGrow: 0,
      flexShrink: 0,
      flexBasis: 'auto',
      width: 13.6,
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      color: tokens.accent,
    },
    stateGlyphDone: {
      color: tokens.forest,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 15.98,
      color: tokens.faint,
    },
    add: {
      width: 22,
      height: 22,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    addOn: {
      backgroundColor: tokens['surface-2'],
    },
    addGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.5,
      lineHeight: 15.75,
      color: tokens.faint,
    },
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.faint,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 4.8,
    },
    titleOpen: {
      flex: 1,
      minWidth: 0,
    },
    title: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      color: tokens['ink-soft'],
    },
    titleDone: {
      color: tokens.faint,
      textDecorationLine: 'line-through',
    },
    remove: {
      width: 20,
      height: 20,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 6,
    },
    removeOn: {
      backgroundColor: tokens['surface-2'],
    },
    removeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 16.5,
      color: tokens.faint,
    },
  });

  function section(
    direction: DependencyDirection,
    heading: string,
    links: DependencyLinkItem[],
    empty: string | null,
    hint?: string,
  ): React.ReactElement {
    const sectionTestID = props.testID !== undefined ? `${props.testID}-${direction}` : undefined;
    const popoverOpen = props.openAddDirection === direction;

    return (
      <View style={[styles.section, popoverOpen && styles.sectionAbove]} testID={sectionTestID}>
        <View style={styles.head}>
          <Text style={styles.heading}>{heading}</Text>
          {props.viewerCanEdit && (
            <View style={[styles.addWrap, popoverOpen && styles.addWrapAbove]}>
              <Pressable
                role="button"
                accessibilityLabel={props.labels.add}
                title={props.labels.add}
                accessibilityState={{ expanded: popoverOpen }}
                aria-haspopup="true"
                onPress={() => props.onAdd(direction)}
                style={({ hovered, focused }) => (hovered || focused ? [styles.add, styles.addOn] : styles.add)}
                testID={sectionTestID !== undefined ? `${sectionTestID}-add` : undefined}
              >
                <Text style={styles.addGlyph}>{props.icon('fas fa-plus')}</Text>
              </Pressable>

              {props.renderAdd?.(direction)}
            </View>
          )}
        </View>

        {/* Over the list, under the heading — and only when there is a list.
            `.tasks-drawer-hint` (`app-drawer.css`): `.74rem`, `1.35`, `--faint`. */}
        {hint !== undefined && links.length > 0 && <Text style={styles.hint}>{hint}</Text>}

        {links.length === 0 && empty !== null && <Text style={styles.empty}>{empty}</Text>}

        {links.map((link) => {
          const rowTestID = sectionTestID !== undefined ? `${sectionTestID}-${link.id}` : undefined;

          return (
            <View style={styles.row} key={link.id} testID={rowTestID}>
              {/* ⚠️ THE TICK IS THE WHOLE POINT OF THE ROW — the vanilla's own
                  words for it (`app-drawer.css`'s `.tasks-depends-item > .fas`
                  block). `task-drawer.js:1680`: `link.open ? 'fas
                  fa-hourglass-half' : 'fas fa-circle-check'`, `--accent` while
                  it is still open and `--forest` once it is done
                  (`.tasks-depends-item.is-done > .fas`). Without it the two
                  lists are titles and nothing else, and whether a blocker is
                  still blocking has to be read from the strike-through alone. */}
              <Text
                style={link.open ? styles.stateGlyph : [styles.stateGlyph, styles.stateGlyphDone]}
                aria-hidden
                testID={rowTestID !== undefined ? `${rowTestID}-state` : undefined}
              >
                {props.icon(link.open ? 'fas fa-hourglass-half' : 'fas fa-circle-check')}
              </Text>

              <Pressable
                role="link"
                onPress={() => props.onOpen(link.id)}
                style={styles.titleOpen}
                testID={rowTestID !== undefined ? `${rowTestID}-open` : undefined}
              >
                <Text style={[styles.title, !link.open && styles.titleDone]} numberOfLines={1} title={link.title}>
                  {link.title}
                </Text>
              </Pressable>

              {props.viewerCanEdit && (
                <Pressable
                  role="button"
                  accessibilityLabel={`${props.labels.remove} ${link.title}`}
                  title={props.labels.remove}
                  onPress={() => props.onRemove(link.id, direction)}
                  style={({ hovered, focused }) => (hovered || focused ? [styles.remove, styles.removeOn] : styles.remove)}
                  testID={rowTestID !== undefined ? `${rowTestID}-remove` : undefined}
                >
                  <Text style={styles.removeGlyph}>{props.icon('fas fa-xmark')}</Text>
                </Pressable>
              )}
            </View>
          );
        })}
      </View>
    );
  }

  return (
    <View style={styles.root} testID={props.testID}>
      {section(
        'blocked_by',
        props.labels.blockedByHeading,
        props.blocked_by,
        props.labels.emptyBlockedBy,
        props.labels.blockedByHint
      )}
      {/* ⚠️ THE SECOND HEADING GOES AWAY WITH ITS LIST — `task-drawer.js:1650`
          (`head.hidden = !waiting.length`), where the first keeps its heading
          and answers with `blocked_by_none` instead. The two are not
          symmetrical on purpose: "nothing is holding this up" is worth saying,
          "nothing is waiting for this" is not. An editor still needs the ⊕,
          so the heading stays whenever they may add one. */}
      {(props.blocking.length > 0 || props.viewerCanEdit) &&
        section('blocking', props.labels.blockingHeading, props.blocking, props.labels.emptyBlocking, props.labels.blockingHint)}
    </View>
  );
}
