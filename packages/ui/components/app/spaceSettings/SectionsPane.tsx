/**
 * The Sections pane — reorder, colour, rename, mark done, delete, describe.
 * The React reading of `space-settings-body.blade.php:108-242` and of the
 * section half of `resources/js/app/space-settings.js` (checklist items
 * 1-5, 17, N10, N11).
 *
 * ⚠️ NO CONFIRM DIALOG HERE. Deleting a section is behind a themed confirm
 * (`TasksConfirm`), which is Tier B's — `onDelete(id)` bubbles straight to
 * the container, which asks before it posts. Same for every other pane.
 *
 * ⚠️ `colourText`/`onColourOpen`/`onColourClose` ARE NOT IN THE CONTRACT'S
 * OWN PROSE TABLE — that table says "colour-popover callbacks" and
 * `text.sections` without spelling either out. `ColourDot` needs a dialog
 * name and a custom-swatch label that live in `text.colour`, not
 * `text.sections`, and something has to decide which dot's key `openColour`
 * holds and tell the container to move focus back to it by id — so this file
 * adds both, additively, rather than leaving `ColourDot` half-wired. Every
 * section's dot key is `` `section-${id}` `` and its DOM id is
 * `` `tasks-section-colour-${id}` ``; `LabelsPane` follows the same shape
 * with its own prefix so `openColour` (one slot, shared by every pane) never
 * collides across rows or panes.
 *
 * ⚠️ AN EMPTIED NAME REVERTS WITH NO REQUEST (item 3), AND THE FIELD IS
 * UNCONTROLLED (`@piju/ui`'s own `TextInput` rule) — so the draft comes from
 * `onChangeText` and "revert" means remounting the box (`./nameDrafts`); a
 * native ref has no `.value` to read or write.
 *
 * ⚠️ THE "ADD SECTION" DRAFT'S NAME FIELD IS RESET BY REMOUNT, NOT BY PROP
 * ALONE — the same uncontrolled-`TextInput` fact as above, on the add form
 * this time. `resetKey` is the escape hatch `CalendarFeedsView.tsx`'s own
 * create form and `FieldsPane.tsx`'s own draft name already use: bump it and
 * the field remounts empty.
 *
 * ⚠️ THE "DONE SECTION" SWITCH IS TOLD THE ACCENT, IT DOES NOT ASSUME IT —
 * `switchColours()` (`../../settings/Toggle`), the same helper `SharePane.tsx`
 * spreads onto its own three switches. Omitting it draws react-native-web's
 * default blue rather than the product's.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { useCoarsePointer } from './pointer';
import { useNameDrafts } from './nameDrafts';
import { useSpaceSettingsPhone } from './phone';
import { switchColours } from '@piju/ui/components/settings/Toggle';
import { Chip } from '../../system/Chip';
import { SectionNote } from '../../../../../resources/js/ui/app/spaceSettings/SectionNote';
import { ColourDot } from '../../../../../resources/js/ui/app/spaceSettings/ColourDot';
import type { ColourText, ColourValue, PaletteSwatch, SectionRow, SectionsText, SpaceSettingsCaps } from './types';

/**
 * The one method this file calls on an order arrow's own node — never named as
 * a DOM type. Same idiom as `SettingsTabStrip.tsx`'s own `Focusable`.
 */
interface Focusable {
  focus?: () => void;
}

export interface SectionDraft {
  name: string;
  isDone: boolean;
}

export interface SectionsPaneProps {
  rows: SectionRow[];
  canEdit: boolean;
  text: SectionsText;
  colourText: ColourText;
  palette: PaletteSwatch[];
  defaultColour: string;
  caps: SpaceSettingsCaps;
  /** The shared colour-popover slot's key, or null when none is open. */
  openColour: string | null;
  /** Which section's description is being written, by id, or null. */
  editingNote: number | null;
  draft: SectionDraft;
  /** Bumped by the container after a successful section add, so the uncontrolled name field remounts empty — see `FieldsPane.tsx`'s own docblock. */
  resetKey?: number;
  icon: (glyph: string) => React.ReactNode;
  renderCustom?: (hex: string, onPick: (hex: string) => void) => React.ReactNode;
  onMove: (id: number, direction: -1 | 1) => void;
  onRename: (id: number, name: string) => void;
  onColour: (id: number, value: ColourValue) => void;
  onToggleDone: (id: number) => void;
  onDelete: (id: number) => void;
  onNoteOpen: (id: number) => void;
  onNoteSave: (id: number, next: string) => void;
  onNoteCancel: (id: number) => void;
  onDraft: (patch: Partial<SectionDraft>) => void;
  onAdd: () => void;
  onColourOpen: (key: string, domId: string) => void;
  onColourClose: (domId: string, restoreFocus: boolean) => void;
  testID?: string;
}

function colourKey(id: number): string {
  return `section-${id}`;
}

function colourDomId(id: number): string {
  return `tasks-section-colour-${id}`;
}

export function SectionsPane(props: SectionsPaneProps): React.ReactElement {
  const tokens = useTokens();
  const coarse = useCoarsePointer();
  const phone = useSpaceSettingsPhone();
  // The phone's (iOS) one-line row: every verb behind a single "⋯".
  const compact = phone?.actions !== undefined;
  const openInThisPane = props.rows.some((row) => colourKey(row.id) === props.openColour);
  const [hoveredArrow, setHoveredArrow] = useState<string | null>(null);
  const [hoveredDone, setHoveredDone] = useState<number | null>(null);
  const [hoveredDelete, setHoveredDelete] = useState<number | null>(null);
  const [addHovered, setAddHovered] = useState(false);
  const names = useNameDrafts();

  /**
   * ⚠️ AMENDMENT 3'S FOCUS RULE, AND REACT NEEDS IT IN BOTH DIRECTIONS.
   * `space-settings.js:322-336` MOVES the pressed button's own node, so focus
   * survives a reorder for free and only has to be handed over when the arrow
   * disables itself at the end of its travel. React re-inserts the row instead,
   * which blurs whatever was focused inside it — so this file names the arrow
   * to focus BEFORE the press and restores it once the new order has painted:
   * the arrow just pressed, or, when that arrow is about to disable itself, the
   * opposite one — the one still worth pressing.
   */
  const arrowRefs = React.useRef(new Map<string, Focusable>());
  const wantsFocus = React.useRef<string | null>(null);

  React.useLayoutEffect(() => {
    const want = wantsFocus.current;

    if (want === null) return;

    wantsFocus.current = null;
    arrowRefs.current.get(want)?.focus?.();
  }, [props.rows]);

  function arrowKey(id: number, direction: -1 | 1): string {
    return `${id}:${direction === -1 ? 'up' : 'down'}`;
  }

  function move(id: number, index: number, direction: -1 | 1): void {
    const landing = index + direction;
    const ends = direction === -1 ? landing === 0 : landing === props.rows.length - 1;

    wantsFocus.current = arrowKey(id, ends ? ((direction * -1) as -1 | 1) : direction);
    props.onMove(id, direction);
  }

  const styles = StyleSheet.create({
    // ⚠️ ALWAYS `display: 'none'`. `app.css:18202`'s
    // `.tasks-settings-tabs.is-tabbed .tasks-settings-pane > .tasks-team-heading`
    // hides this heading the moment `wireTabs()` runs — which this page does
    // unconditionally, having no no-script state (checklist item 21), so the
    // heading is as invisible (and, `display: none` being what it is, as
    // absent from the accessibility tree) on the live Blade page today as it
    // is here. See `FieldsPane.tsx`'s own docblock on this same rule.
    heading: {
      display: 'none',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      fontFamily: tokens['font-sans'],
      fontSize: 15.2,
      lineHeight: 20,
      fontWeight: 700,
      color: tokens.ink,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      marginTop: 4,
      fontSize: 13,
      lineHeight: 18,
      color: tokens.muted,
    },
    // `.tasks-settings-list` (app.css:10402-10410) — a card, not a bare stack.
    //
    // ⚠️ NO `overflow: 'hidden'`, AND THE ROWS CARRY THE CORNERS INSTEAD.
    // Blade's rule has it, but there the colour popover's containing block is
    // `.tasks-settings-tabs` (`position: relative`, app.css:18375), an
    // ANCESTOR of this list — so the clip never reaches it. In react-native-web
    // the popover is positioned against the dot's own wrapper, INSIDE a row
    // inside this list, so `overflow: hidden` here would swallow the palette
    // whole. The first and last rows round their own outer corners, which is
    // the only thing the clip was doing.
    //
    // ⚠️ `zIndex` WHEN A DOT IN THIS PANE IS OPEN — see `ColourDot.tsx`'s own
    // note on react-native-web's `z-index: 0` base style. Without it the "add
    // a section" row below paints over a popover opened on the last row.
    list: {
      marginTop: 8.8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 12,
      backgroundColor: tokens.surface,
      zIndex: openInThisPane ? 30 : 0,
    },
    // `.tasks-settings-row` (app.css:10412-10421).
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 8.8,
      paddingHorizontal: 12.8,
      borderBottomWidth: 1,
      borderBottomStyle: 'solid',
      borderBottomColor: tokens.line,
    },
    rowFirst: {
      borderTopLeftRadius: 12,
      borderTopRightRadius: 12,
    },
    // `.tasks-settings-row:last-child { border-bottom: 0 }` (app.css:10424).
    rowLast: {
      borderBottomWidth: 0,
      borderBottomLeftRadius: 12,
      borderBottomRightRadius: 12,
    },
    rowRaised: {
      zIndex: 30,
    },
    // `.tasks-order-buttons` (app.css:10473-10478) — a COLUMN of half-height
    // buttons, so the pair together is one row tall and a list of sections does
    // not grow a line for controls that only nudge it.
    orderButtons: {
      flexDirection: 'column',
      gap: 1,
      flexShrink: 0,
    },
    // `.tasks-order-buttons .tasks-icon-button` (app.css:10480). The general
    // `.tasks-icon-button:hover` (`:4855`) still applies to a non-disabled
    // arrow — only `[disabled]:hover` (`:11050`) is neutralised, which is why
    // `orderButtonHovered` below is gated on the arrow's own `disabled` prop.
    orderButton: {
      width: 22,
      height: 15,
      minWidth: coarse ? 40 : undefined,
      minHeight: coarse ? 40 : undefined,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
    },
    // `.tasks-icon-button:hover` (`app.css:4855`) — background and border;
    // reused for every `.tasks-icon-button` on this pane (order arrows, done,
    // delete), the same shared class `ViewTabsPane.tsx`'s own toggle draws.
    iconButtonHovered: {
      backgroundColor: tokens['surface-2'],
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    // `.tasks-order-buttons .tasks-icon-button[disabled]` (app.css:10481).
    orderButtonOff: {
      opacity: 0.3,
    },
    orderGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.28,
      lineHeight: 9.28,
      color: tokens.muted,
    },
    orderGlyphHovered: {
      color: tokens['ink-soft'],
    },
    iconButton: {
      // `.tasks-icon-button` is a 26px square (app.css:4485-4487), grown to 40
      // by `app.css:11257/11344-11366` on a COARSE POINTER ONLY — see
      // `./pointer`.
      minWidth: coarse ? 40 : 26,
      minHeight: coarse ? 40 : 26,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
      // Reserved, transparent at rest, so `iconButtonHovered`'s real border
      // does not shift the box — the same fix `ViewTabsPane.tsx` makes.
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    iconButtonOn: {
      backgroundColor: tokens['surface-2'],
    },
    iconGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 13,
      color: tokens.muted,
    },
    iconGlyphHovered: {
      color: tokens['ink-soft'],
    },
    iconGlyphOn: {
      color: tokens.forest,
    },
    iconGlyphDanger: {
      color: tokens.brick,
    },
    // `.tasks-icon-button--danger:hover` (`app.css:4861`) sets ONLY `color`
    // and `background` — it never touches `border-color` at all. That is
    // not the same as overriding it back to transparent: both `:hover`
    // rules match the delete button at once (it carries BOTH classes), and
    // the cascade only lets the higher-specificity danger rule win where
    // the two rules actually CONFLICT on the same property. Since
    // `border-color` is not one of them, the plain `.tasks-icon-button:hover`
    // (`app.css:4855`) still applies underneath it, same as it does for
    // every other icon button on this pane. A prior pass read this
    // backwards — as the more specific rule suppressing the border entirely
    // — and left the delete button's hover border transparent.
    iconButtonDangerHovered: {
      backgroundColor: tokens['brick-tint'],
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    staticDot: {
      width: 16,
      height: 16,
      borderRadius: 999,
    },
    // `input.tasks-settings-name--field` (app.css:10440-10448) — the row's
    // NAME, drawn to look like one until it is touched: no border at rest, the
    // row's own font, 2.4/5.6 of padding.
    //
    // ⚠️ NO 40px TARGET, ON EITHER POINTER. The coarse block grows
    // `.tasks-section-name`/`.tasks-label-name` (app.css:11295-11305) — the
    // BOARD's and the label pill's in-place titles — and names neither of the
    // settings list's own two fields. 40 here was ~14px of invented height on
    // every row, at every pointer.
    name: {
      flex: 1,
      minWidth: 120,
      paddingVertical: 2.4,
      paddingHorizontal: 5.6,
      borderRadius: 7,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
      backgroundColor: 'transparent',
      color: tokens.ink,
      fontFamily: tokens['font-sans'],
      fontSize: 14.4,
      fontWeight: 600,
      outlineStyle: 'none',
    },
    // `.tasks-settings-name` (app.css:10427-10432) — what a reader with no edit
    // right sees in the same slot.
    nameStatic: {
      flex: 1,
      minWidth: 120,
      fontFamily: tokens['font-sans'],
      fontSize: 14.4,
      fontWeight: 600,
      color: tokens.ink,
    },
    actions: {
      flexDirection: 'row',
      gap: 2,
    },
    // `.tasks-settings-empty` (app.css:10496-10500) — a row inside the card,
    // not a loose sentence beside it.
    empty: {
      fontFamily: tokens['font-sans'],
      paddingVertical: 11.2,
      paddingHorizontal: 12.8,
      fontSize: 13.12,
      color: tokens.faint,
    },
    add: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 7.2,
      marginTop: 9.6,
    },
    addInput: {
      minWidth: 0,
      flexGrow: 1,
      paddingVertical: 6,
      paddingHorizontal: 8,
      // ⚠️ 30px WITH A MOUSE, 40 ON A THUMB. `.uk-form-small`'s own height is
      // 30 and `app.css:11276-11277` grows it inside `.tasks-shell` under
      // `@media (pointer: coarse)` alone — see `./pointer`.
      minHeight: coarse ? 40 : 30,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      color: tokens.ink,
      fontFamily: tokens['font-sans'],
      fontSize: 13.6,
      outlineStyle: 'none',
    },
    check: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    // The phone's add form: the name full width, the switch row with its switch
    // at the end, the button full width.
    addPhone: {
      flexDirection: 'column',
      alignItems: 'stretch',
    },
    checkPhone: {
      flexDirection: 'row-reverse',
      justifyContent: 'space-between',
    },
    checkLabelPhone: {
      flexGrow: 1,
      flexShrink: 1,
    },
    addButtonPhone: {
      justifyContent: 'center',
    },
    more: {
      minWidth: 44,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    addButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      // `.nl-btn-sm`'s 40px target is `@media (pointer: coarse)` only
      // (`app.css:11257/11275-11277`); with a mouse the padding is the height.
      // See `./pointer`.
      minHeight: coarse ? 40 : undefined,
      paddingVertical: 7,
      paddingHorizontal: 13,
      borderRadius: 8,
      backgroundColor: tokens.accent,
    },
    // `.nl-btn-primary:hover` (`dispatch-shell.css:222-227`) — a darker fill;
    // text stays `--on-accent`, and `translateY(-1px)` has no portable
    // spelling and is dropped, the same reasoning `LabelsPane.tsx`'s own
    // add button records.
    addButtonHovered: {
      backgroundColor: tokens['accent-deep'],
    },
    addButtonText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      fontWeight: 700,
      color: tokens['on-accent'],
    },
  });

  // ⚠️ REMOUNT, NOT A PROP CHANGE — `TextInput` is uncontrolled (`defaultValue`),
  // so clearing `draft.name` after a successful add does not touch what an
  // already-mounted `<input>` is showing. Same escape hatch `FieldsPane.tsx`'s
  // own `nameKey` uses, and `CalendarFeedsView.tsx`'s create form before it.
  const nameKey = props.resetKey === undefined ? 'section-draft-name' : `section-draft-name-${props.resetKey}`;

  return (
    <View testID={props.testID}>
      {/* Phone: the bar names the page, with its icon — no lone icon over the copy. */}
      {phone !== null ? null : (
        <Text role="heading" aria-level={2} style={styles.heading}>
          {props.icon('fa-table-columns')}
          {props.text.heading}
        </Text>
      )}
      <Text style={styles.hint}>{props.text.hint}</Text>

      {/*
        `<ul class="tasks-settings-list" id="tasks-section-list">` (body `:114`).
        The id has no reader today — `list.blade.php` deep-links only
        `#tasks-field-list` — but it is half of the pair the container's hash
        lookup walks, and `ViewTabsPane`/`FieldsPane` already carry theirs.
      */}
      <View id="tasks-section-list" style={styles.list}>
        {props.rows.length === 0 && <Text style={styles.empty}>{props.text.empty}</Text>}

        {props.rows.map((row, index) => {
          const key = colourKey(row.id);
          const domId = colourDomId(row.id);
          const first = index === 0;
          const last = index === props.rows.length - 1;

          return (
            <View
              key={row.id}
              style={[styles.row, first && styles.rowFirst, last && styles.rowLast, props.openColour === key && styles.rowRaised]}
              dataSet={{ sectionId: row.id }}
            >
              {props.canEdit && !compact && (
                <View style={styles.orderButtons}>
                  <Pressable
                    ref={(node) => {
                      const at = arrowKey(row.id, -1);

                      if (node === null) arrowRefs.current.delete(at);
                      else arrowRefs.current.set(at, node);
                    }}
                    role="button"
                    accessibilityLabel={props.text.moveUp}
                    title={props.text.moveUp}
                    disabled={first}
                    style={[
                      styles.orderButton,
                      !first && hoveredArrow === arrowKey(row.id, -1) && styles.iconButtonHovered,
                      first && styles.orderButtonOff,
                    ]}
                    onPress={() => move(row.id, index, -1)}
                    onHoverIn={() => setHoveredArrow(arrowKey(row.id, -1))}
                    onHoverOut={() => setHoveredArrow((current) => (current === arrowKey(row.id, -1) ? null : current))}
                    testID={props.testID === undefined ? undefined : `${props.testID}-up-${row.id}`}
                  >
                    <Text
                      style={[styles.orderGlyph, !first && hoveredArrow === arrowKey(row.id, -1) && styles.orderGlyphHovered]}
                    >
                      {props.icon('fa-chevron-up')}
                    </Text>
                  </Pressable>
                  <Pressable
                    ref={(node) => {
                      const at = arrowKey(row.id, 1);

                      if (node === null) arrowRefs.current.delete(at);
                      else arrowRefs.current.set(at, node);
                    }}
                    role="button"
                    accessibilityLabel={props.text.moveDown}
                    title={props.text.moveDown}
                    disabled={last}
                    style={[
                      styles.orderButton,
                      !last && hoveredArrow === arrowKey(row.id, 1) && styles.iconButtonHovered,
                      last && styles.orderButtonOff,
                    ]}
                    onPress={() => move(row.id, index, 1)}
                    onHoverIn={() => setHoveredArrow(arrowKey(row.id, 1))}
                    onHoverOut={() => setHoveredArrow((current) => (current === arrowKey(row.id, 1) ? null : current))}
                    testID={props.testID === undefined ? undefined : `${props.testID}-down-${row.id}`}
                  >
                    <Text
                      style={[styles.orderGlyph, !last && hoveredArrow === arrowKey(row.id, 1) && styles.orderGlyphHovered]}
                    >
                      {props.icon('fa-chevron-down')}
                    </Text>
                  </Pressable>
                </View>
              )}

              {props.canEdit && !(compact && props.openColour !== key) ? (
                <ColourDot
                  value={row.colour}
                  label={props.text.colour}
                  palette={props.palette}
                  defaultColour={props.defaultColour}
                  open={props.openColour === key}
                  domId={domId}
                  dialogLabel={props.colourText.dialog}
                  customLabel={props.colourText.custom}
                  renderCustom={props.renderCustom}
                  icon={props.icon}
                  onToggle={() => props.onColourOpen(key, domId)}
                  onPick={(hex) => props.onColour(row.id, { hex, colored: true })}
                  onClose={(restoreFocus) => props.onColourClose(domId, restoreFocus)}
                  onKeyDown={() => undefined}
                  testID={props.testID === undefined ? undefined : `${props.testID}-colour-${row.id}`}
                />
              ) : (
                row.colour.colored !== false && (
                  <View
                    style={[styles.staticDot, { backgroundColor: row.colour.hex }]}
                    testID={props.testID === undefined ? undefined : `${props.testID}-static-colour-${row.id}`}
                  />
                )
              )}

              {props.canEdit ? (
                <TextInput
                  key={names.resetKey(row.id)}
                  defaultValue={row.name}
                  maxLength={props.caps.sectionName}
                  accessibilityLabel={props.text.nameLabel}
                  onChangeText={names.track(row.id)}
                  onBlur={() => names.commit(row.id, row.name, (said) => props.onRename(row.id, said))}
                  style={styles.name}
                  testID={props.testID === undefined ? undefined : `${props.testID}-name-${row.id}`}
                />
              ) : (
                <Text style={styles.nameStatic}>{row.name}</Text>
              )}

              {row.isDone && (!props.canEdit || compact) && <Chip label={props.text.doneChip} />}

              {props.canEdit && !compact && (
                <View style={styles.actions}>
                  <Pressable
                    role="button"
                    accessibilityLabel={props.text.toggleDone}
                    title={props.text.toggleDone}
                    aria-pressed={row.isDone}
                    style={[
                      styles.iconButton,
                      hoveredDone === row.id && styles.iconButtonHovered,
                      row.isDone && styles.iconButtonOn,
                    ]}
                    onPress={() => props.onToggleDone(row.id)}
                    onHoverIn={() => setHoveredDone(row.id)}
                    onHoverOut={() => setHoveredDone((current) => (current === row.id ? null : current))}
                    testID={props.testID === undefined ? undefined : `${props.testID}-done-${row.id}`}
                  >
                    <Text
                      style={[
                        styles.iconGlyph,
                        hoveredDone === row.id && styles.iconGlyphHovered,
                        row.isDone && styles.iconGlyphOn,
                      ]}
                    >
                      {props.icon('fa-circle-check')}
                    </Text>
                  </Pressable>
                  <Pressable
                    role="button"
                    accessibilityLabel={props.text.delete}
                    title={props.text.deleteHint}
                    style={[styles.iconButton, hoveredDelete === row.id && styles.iconButtonDangerHovered]}
                    onPress={() => props.onDelete(row.id)}
                    onHoverIn={() => setHoveredDelete(row.id)}
                    onHoverOut={() => setHoveredDelete((current) => (current === row.id ? null : current))}
                    testID={props.testID === undefined ? undefined : `${props.testID}-delete-${row.id}`}
                  >
                    <Text style={[styles.iconGlyph, styles.iconGlyphDanger]}>{props.icon('fa-trash')}</Text>
                  </Pressable>
                </View>
              )}

              {props.canEdit && phone?.actions !== undefined && phone.actions({
                label: phone?.moreLabel ? `${row.name}, ${phone.moreLabel}` : row.name,
                items: [
                  { key: 'up', label: props.text.moveUp, disabled: first, onPress: () => props.onMove(row.id, -1) },
                  { key: 'down', label: props.text.moveDown, disabled: last, onPress: () => props.onMove(row.id, 1) },
                  { key: 'done', label: props.text.toggleDone, on: row.isDone, onPress: () => props.onToggleDone(row.id) },
                  { key: 'colour', label: props.text.colour, onPress: () => props.onColourOpen(key, domId) },
                  { key: 'note', label: row.description === '' ? props.text.note.add : props.text.note.open, onPress: () => props.onNoteOpen(row.id) },
                  { key: 'delete', label: props.text.delete, danger: true, onPress: () => props.onDelete(row.id) },
                ],
                children: (
                  <Pressable role="button" accessibilityLabel={phone?.moreLabel ? `${row.name}, ${phone.moreLabel}` : row.name} style={styles.more} testID={props.testID === undefined ? undefined : `${props.testID}-more-${row.id}`}>
                    <Text style={styles.iconGlyph}>{props.icon('fa-ellipsis')}</Text>
                  </Pressable>
                ),
              })}

              {(!compact || row.description !== '' || props.editingNote === row.id) && <View style={{ width: '100%' }}>
              <SectionNote
                description={row.description}
                editable={props.canEdit}
                max={props.caps.description}
                editing={props.editingNote === row.id}
                text={props.text.note}
                icon={props.icon}
                onOpen={() => props.onNoteOpen(row.id)}
                onSave={(next) => props.onNoteSave(row.id, next)}
                onCancel={() => props.onNoteCancel(row.id)}
                testID={props.testID === undefined ? undefined : `${props.testID}-note-${row.id}`}
              />
              </View>}
            </View>
          );
        })}
      </View>

      {props.canEdit && (
        <View style={[styles.add, phone !== null && styles.addPhone]}>
          <TextInput
            key={nameKey}
            defaultValue={props.draft.name}
            placeholder={props.text.newPlaceholder}
            placeholderTextColor={tokens.faint}
            maxLength={props.caps.sectionName}
            onChangeText={(next) => props.onDraft({ name: next })}
            style={styles.addInput}
            testID={props.testID === undefined ? undefined : `${props.testID}-draft-name`}
          />
          {/*
            ⚠️ THE WORDS ARE A SECOND WAY TO THE SWITCH. Blade wraps both in one
            `<label class="tasks-settings-check">` (body `:233-236`), so the
            sentence is as pressable as the box. `ui/settings/Toggle.tsx:118-131`
            — the component Amendment 1 named — draws that as a SIBLING
            `Pressable` calling the same handler, never a wrapper around the
            switch (a wrapper double-fires on one touch; `Toggle.tsx`'s own
            docblock explains why). This is that idiom with the order Blade
            uses, box first.
          */}
          <View style={[styles.check, phone !== null && styles.checkPhone]}>
            <Switch
              value={props.draft.isDone}
              onValueChange={(next) => props.onDraft({ isDone: next })}
              accessibilityLabel={props.text.doneChip}
              testID={props.testID === undefined ? undefined : `${props.testID}-draft-done`}
              {...switchColours(tokens, undefined)}
            />
            <Pressable
              // Phone: the switch carries the name — the label is not a second element.
              aria-hidden={phone !== null || undefined}
              accessibilityLabel={props.text.doneChip}
              style={phone !== null ? styles.checkLabelPhone : undefined}
              onPress={() => props.onDraft({ isDone: !props.draft.isDone })}
              testID={props.testID === undefined ? undefined : `${props.testID}-draft-done-label`}
            >
              <Text style={styles.checkLabel}>{props.text.doneChip}</Text>
            </Pressable>
          </View>
          <Pressable
            role="button"
            accessibilityLabel={props.text.add}
            style={[styles.addButton, phone !== null && styles.addButtonPhone, addHovered && styles.addButtonHovered]}
            onPress={props.onAdd}
            onHoverIn={() => setAddHovered(true)}
            onHoverOut={() => setAddHovered(false)}
            testID={props.testID === undefined ? undefined : `${props.testID}-add`}
          >
            <Text style={styles.addButtonText}>
              {props.icon('fa-plus')}
              {props.text.add}
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
