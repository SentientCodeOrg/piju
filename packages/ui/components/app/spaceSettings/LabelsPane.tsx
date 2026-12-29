/**
 * The Labels pane — colour, rename, delete, add. The React reading of
 * `space-settings-body.blade.php:244-317` and of the label half of
 * `resources/js/app/space-settings.js` (checklist items 6, 8, 17).
 *
 * ⚠️ NO CONFIRM DIALOG HERE — same rule as `SectionsPane.tsx`: `onDelete(id)`
 * bubbles to the container, which asks before it posts.
 *
 * ⚠️ A REFUSED SAVE REVERTS **BOTH** THE NAME AND THE COLOUR, NEVER JUST ONE
 * (item 8). This file cannot know a save was refused — that answer arrives
 * at the container, well after this component has moved on — so it is the
 * CONTAINER's job to revert both by re-rendering this pane with the row's
 * last-accepted `name`/`colour` once a refusal comes back; this file simply
 * never invents a controlled `value` that would fight that revert. The name
 * field is uncontrolled (`defaultValue`), so a revert means a fresh mount —
 * the container keys this pane's rows (or the row itself) so React remounts
 * the field rather than leaving stale text in an uncontrolled input.
 *
 * ⚠️ `colourText`/`onColourOpen`/`onColourClose` — same addition
 * `SectionsPane.tsx` makes and explains in its own docblock. Every label's
 * dot key is `` `label-${id}` ``, the "add label" draft's own dot is
 * `label-new`.
 *
 * ⚠️ `.tasks-member` IS A PILL, NOT `.tasks-settings-row` — measured against
 * `space-settings-body.blade.php:266` (`<li class="tasks-member"
 * data-label-id="…">`) and `app.css:4517-4527`. `FieldsPane.tsx`'s own
 * docblock makes the identical point for its own list, because a field's row
 * is the SAME markup: `space-settings-body.blade.php:382` renders a field's
 * name with the very `tasks-label-name` class a label's own name field
 * carries (`:273`), and both rows' "org-wide"/"type" badge is `tasks-label-
 * scope` (`:287` here, `:394` there — `app.css:11859-11868`). This file's
 * `row`/`list`/`name`/`nameStatic`/`remove`/`removeGlyph`/`empty` styles are
 * `FieldsPane.tsx`'s own, unstacked (labels never grow a choice editor, so
 * `.tasks-member--stacked` never applies here); the "org-wide" scope badge
 * reuses `FieldsPane.tsx`'s `typeChip`/`typeChipText` pair for the same
 * reason.
 *
 * ⚠️ THE "ADD LABEL" DRAFT'S NAME FIELD IS RESET BY REMOUNT, NOT BY PROP
 * ALONE — `TextInput` is uncontrolled (`defaultValue`); `resetKey` is the
 * same escape hatch `FieldsPane.tsx`'s own draft name and
 * `CalendarFeedsView.tsx`'s create form already use.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { useCoarsePointer } from './pointer';
import { useSpaceSettingsPhone } from './phone';
import { useNameDrafts } from './nameDrafts';
import { ColourDot } from '../../../../../resources/js/ui/app/spaceSettings/ColourDot';
import type { ColourText, ColourValue, LabelRow, LabelsText, PaletteSwatch, SpaceSettingsCaps } from './types';

export interface LabelDraft {
  name: string;
  colour: ColourValue;
}

export interface LabelsPaneProps {
  rows: LabelRow[];
  canEdit: boolean;
  text: LabelsText;
  colourText: ColourText;
  palette: PaletteSwatch[];
  defaultColour: string;
  caps: SpaceSettingsCaps;
  /** The shared colour-popover slot's key, or null when none is open. */
  openColour: string | null;
  draft: LabelDraft;
  /** Bumped by the container after a successful label add, so the uncontrolled name field remounts empty — see this file's own docblock. */
  resetKey?: number;
  icon: (glyph: string) => React.ReactNode;
  renderCustom?: (hex: string, onPick: (hex: string) => void) => React.ReactNode;
  onRename: (id: number, name: string) => void;
  onColour: (id: number, value: ColourValue) => void;
  onDelete: (id: number) => void;
  onDraft: (patch: Partial<LabelDraft>) => void;
  onAdd: () => void;
  onColourOpen: (key: string, domId: string) => void;
  onColourClose: (domId: string, restoreFocus: boolean) => void;
  testID?: string;
}

const NEW_LABEL_COLOUR_KEY = 'label-new';
const NEW_LABEL_COLOUR_DOM_ID = 'tasks-label-colour-new';

function colourKey(id: number): string {
  return `label-${id}`;
}

function colourDomId(id: number): string {
  return `tasks-label-colour-${id}`;
}

export function LabelsPane(props: LabelsPaneProps): React.ReactElement {
  const onPhone = useSpaceSettingsPhone() !== null;
  const tokens = useTokens();
  const coarse = useCoarsePointer();
  const openInThisPane = props.rows.some((row) => colourKey(row.id) === props.openColour);
  const [hoveredRemove, setHoveredRemove] = useState<number | null>(null);
  const [addHovered, setAddHovered] = useState(false);
  const names = useNameDrafts();

  const styles = StyleSheet.create({
    // ⚠️ ALWAYS `display: 'none'`. `app.css:18202`'s
    // `.tasks-settings-tabs.is-tabbed .tasks-settings-pane > .tasks-team-heading`
    // hides this heading the moment `wireTabs()` runs — which this page does
    // unconditionally, having no no-script state (checklist item 21). See
    // `FieldsPane.tsx`'s own docblock on this same rule.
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
    // `.tasks-member-list` (app.css:4508-4515) — see this file's own
    // docblock on why this is `FieldsPane.tsx`'s list geometry, not
    // `.tasks-settings-row`'s.
    // ⚠️ `zIndex` WHILE ONE OF THIS PANE'S DOTS IS OPEN — see `ColourDot.tsx`'s
    // own note on react-native-web's `position: relative; z-index: 0` base
    // `View` style, which makes every pill and every block on this pane its own
    // stacking context. Without this the "add a label" row below paints over a
    // palette opened on a pill in the list.
    list: {
      marginTop: 4.8,
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'flex-start',
      gap: 5.6,
      zIndex: openInThisPane ? 30 : 0,
    },
    rowRaised: {
      zIndex: 30,
    },
    // `.tasks-member` (app.css:4517-4527).
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
      paddingVertical: 2.4,
      paddingRight: 4.8,
      paddingLeft: 9.6,
    },
    // `.tasks-label-dot` (app.css:10490-10494).
    staticDot: {
      width: 9,
      height: 9,
      borderRadius: 999,
    },
    // `.tasks-label-name` (app.css:11839-11855), inheriting `.tasks-member`'s
    // own font (`font: inherit`, `app.css:4517-4527`).
    name: {
      minWidth: 90,
      // ⚠️ `.tasks-label-name` IS one of the "text that IS an input" controls
      // `app.css:11295-11305` grows to 40px on a coarse pointer, and it had no
      // target at all before. Fine pointers keep the 2px padding the pill is
      // drawn around. See `./pointer`.
      minHeight: coarse ? 40 : undefined,
      paddingVertical: 2,
      paddingHorizontal: 4,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
      backgroundColor: 'transparent',
      color: tokens.ink,
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      fontWeight: 600,
      outlineStyle: 'none',
    },
    nameStatic: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      fontWeight: 600,
      color: tokens.ink,
    },
    // `.tasks-label-scope` (app.css:11859-11868) — the same badge
    // `FieldsPane.tsx` draws for its own (read-only) type chip.
    scope: {
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 999,
      paddingVertical: 1.6,
      paddingHorizontal: 7.2,
    },
    scopeText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.4,
      letterSpacing: 0.6,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    // `.tasks-member-remove` (app.css:4530-4543) is a 16px disc, grown to 40
    // by `app.css:11257/11352-11366` on a COARSE POINTER ONLY — see
    // `./pointer`. Drawn at 40 with a mouse it is two and a half times the ✕
    // the before-shots show on a pill 20px tall.
    remove: {
      minWidth: coarse ? 40 : 16,
      minHeight: coarse ? 40 : 16,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 999,
    },
    // `.tasks-member-remove:hover` (app.css:4899) — a brick wash and brick text.
    removeHovered: {
      backgroundColor: tokens['brick-tint'],
    },
    removeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.92,
      color: tokens.faint,
    },
    removeGlyphHovered: {
      color: tokens.brick,
    },
    // `.tasks-member-empty` (app.css:4546-4549).
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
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
      // ⚠️ 30px WITH A MOUSE, 40 ON A THUMB. `.uk-form-small`'s own height is
      // 30 and `app.css:11276-11277` grows it inside `.tasks-shell` under
      // `@media (pointer: coarse)` alone — see `./pointer`.
      minHeight: coarse ? 40 : 30,
      paddingVertical: 6,
      paddingHorizontal: 8,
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
    // `.tasks-member-add` carries `.nl-btn-primary` too (it draws the same
    // accent fill `addButton` reads off, `dispatch-shell.css:213-217`), so its
    // hover is `.nl-btn-primary:hover` (`:222-227`) — a darker fill; the text
    // stays `--on-accent`, and the rule's own `translateY(-1px)` has no
    // portable spelling (`Style` admits no array) and is dropped.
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

  // ⚠️ REMOUNT, NOT A PROP CHANGE — see this file's own docblock.
  const nameKey = props.resetKey === undefined ? 'label-draft-name' : `label-draft-name-${props.resetKey}`;

  return (
    <View testID={props.testID}>
      {/* Phone: the bar names the page, with its icon — no lone icon over the copy. */}
      {onPhone ? null : (
        <Text role="heading" aria-level={2} style={styles.heading}>
          {props.icon('fa-tag')}
          {props.text.heading}
        </Text>
      )}
      <Text style={styles.hint}>{props.text.hint}</Text>

      {/* `<ul class="tasks-member-list" id="tasks-label-list">` (body `:250`). */}
      <View id="tasks-label-list" style={styles.list}>
        {props.rows.length === 0 && <Text style={styles.empty}>{props.text.empty}</Text>}

        {props.rows.map((row) => {
          const key = colourKey(row.id);
          const domId = colourDomId(row.id);

          return (
            <View
              key={row.id}
              style={[styles.row, props.openColour === key && styles.rowRaised]}
              dataSet={{ labelId: row.id }}
            >
              {props.canEdit ? (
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
                  onPick={(hex) => props.onColour(row.id, { hex, colored: null })}
                  onClose={(restoreFocus) => props.onColourClose(domId, restoreFocus)}
                  onKeyDown={() => undefined}
                  testID={props.testID === undefined ? undefined : `${props.testID}-colour-${row.id}`}
                />
              ) : (
                row.colour.colored !== false && (
                  <View style={[styles.staticDot, { backgroundColor: row.colour.hex }]} />
                )
              )}

              {props.canEdit ? (
                <TextInput
                  key={names.resetKey(row.id)}
                  defaultValue={row.name}
                  maxLength={props.caps.labelName}
                  accessibilityLabel={props.text.nameLabel}
                  onChangeText={names.track(row.id)}
                  onBlur={() => names.commit(row.id, row.name, (said) => props.onRename(row.id, said))}
                  style={styles.name}
                  testID={props.testID === undefined ? undefined : `${props.testID}-name-${row.id}`}
                />
              ) : (
                <Text style={styles.nameStatic}>{row.name}</Text>
              )}

              {row.orgWide && (
                <View style={styles.scope}>
                  <Text style={styles.scopeText}>{props.text.orgWide}</Text>
                </View>
              )}

              {props.canEdit && (
                <Pressable
                  role="button"
                  accessibilityLabel={props.text.delete}
                  style={[styles.remove, hoveredRemove === row.id && styles.removeHovered]}
                  onPress={() => props.onDelete(row.id)}
                  onHoverIn={() => setHoveredRemove(row.id)}
                  onHoverOut={() => setHoveredRemove((current) => (current === row.id ? null : current))}
                  testID={props.testID === undefined ? undefined : `${props.testID}-delete-${row.id}`}
                >
                  <Text style={[styles.removeGlyph, hoveredRemove === row.id && styles.removeGlyphHovered]}>
                    {props.icon('fa-xmark')}
                  </Text>
                </Pressable>
              )}
            </View>
          );
        })}
      </View>

      {props.canEdit && (
        <View style={styles.add}>
          <TextInput
            key={nameKey}
            defaultValue={props.draft.name}
            placeholder={props.text.newPlaceholder}
            placeholderTextColor={tokens.faint}
            maxLength={props.caps.labelName}
            onChangeText={(next) => props.onDraft({ name: next })}
            style={styles.addInput}
            testID={props.testID === undefined ? undefined : `${props.testID}-draft-name`}
          />

          <ColourDot
            value={props.draft.colour}
            label={props.text.colour}
            palette={props.palette}
            defaultColour={props.defaultColour}
            open={props.openColour === NEW_LABEL_COLOUR_KEY}
            domId={NEW_LABEL_COLOUR_DOM_ID}
            dialogLabel={props.colourText.dialog}
            customLabel={props.colourText.custom}
            renderCustom={props.renderCustom}
            icon={props.icon}
            onToggle={() => props.onColourOpen(NEW_LABEL_COLOUR_KEY, NEW_LABEL_COLOUR_DOM_ID)}
            onPick={(hex) => props.onDraft({ colour: { hex, colored: null } })}
            onClose={(restoreFocus) => props.onColourClose(NEW_LABEL_COLOUR_DOM_ID, restoreFocus)}
            onKeyDown={() => undefined}
            testID={props.testID === undefined ? undefined : `${props.testID}-draft-colour`}
          />

          <Pressable
            role="button"
            accessibilityLabel={props.text.add}
            style={[styles.addButton, addHovered && styles.addButtonHovered]}
            onPress={props.onAdd}
            onHoverIn={() => setAddHovered(true)}
            onHoverOut={() => setAddHovered(false)}
            testID={props.testID === undefined ? undefined : `${props.testID}-add`}
          >
            {/*
              ⚠️ THE WORD, NOT THE GLYPH ALONE. `space-settings-body.blade.php:313`
              draws this button as `<i class="fa-plus"></i>{{ __('app.add') }}`,
              exactly as the Sections and Fields add forms do — an icon-only
              button here was the odd one out of the three, found by diffing the
              before/after screenshot text.
            */}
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
