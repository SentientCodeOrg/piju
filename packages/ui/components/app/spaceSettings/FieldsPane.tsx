/**
 * The Custom fields pane — templates, the field list (with a dropdown's
 * choice editor stacked into a select-type row), and the "add a field" form.
 * The React reading of `space-settings-body.blade.php:319-446` and of the
 * field half of `resources/js/app/space-settings.js` (checklist items 9,
 * 11-14, 17, 20).
 *
 * ⚠️ `.tasks-member` IS A PILL, NOT `.tasks-settings-row`. Measured against
 * `space-settings-body.blade.php:378` (`<li class="tasks-member {{ …
 * tasks-member--stacked }}">`) and `app.css:4517-4527` — this is the SAME
 * list style the Labels pane uses in the real markup, which is why the
 * geometry below is a rounded, self-sizing chip rather than a full-width
 * bordered row.
 *
 * ⚠️ A SELECT-TYPE ROW STACKS; NOTHING ELSE DOES. `.tasks-member--stacked`
 * (`app.css:10589-10607`) wraps the row onto a second line, squares its
 * corners and stretches it to the list's own width — without it a choice
 * editor renders inside a 999px-radius pill, which the CSS's own comment
 * calls a mistake. `#tasks-field-list { align-items: flex-start }` is why the
 * OTHER rows do not stretch to match a tall one; reproduced here as the
 * list's own `alignItems: 'flex-start'` since Tier A has no ambient stretch
 * to override.
 *
 * ⚠️ THE TEMPLATE BUTTON'S "ALREADY ADDED" STATE USES NEITHER `disabled` NOR
 * `accessibilityState.disabled` — MEASURED against a running `Pressable`,
 * not assumed from the contract's own prose, which turned out to describe an
 * API this package does not have. `accessibilityState.disabled` is inert:
 * `packages/ui/primitives.tsx`'s own `Pressable` wrapper reads only
 * `checked`/`expanded`/`selected` off that object. And `disabled` cannot be
 * used either, for the opposite reason — this control's `role="button"`
 * makes react-native-web render a REAL `<button>`
 * (`AccessibilityUtil.propsToAccessibilityComponent`), and its own
 * `createDOMProps` then "enhances with native semantics": `aria-disabled`
 * true on a `button` host also sets the DOM `disabled` PROPERTY
 * (`node_modules/react-native-web/dist/modules/createDOMProps/index.js:
 * 314-318`), which drops the button from the tab order no matter what
 * `tabIndex` says — the opposite of what checklist item 20 asks for. This
 * file sets `aria-disabled` through the Pressable's own `ref` instead, the
 * same escape hatch `primitives.tsx`'s `useTitledRef` already uses for
 * `title` — a real DOM feature with no forwarded prop — and leaves
 * `onPress` itself `undefined` when a template is already on the board, so
 * "pressing it calls nothing" needs no `disabled`-driven press guard at all.
 *
 * ⚠️ THE "ADD FIELD" DRAFT'S NAME FIELD IS RESET BY REMOUNT, NOT BY PROP
 * ALONE. `TextInput` is uncontrolled (`defaultValue`); a container that
 * clears its own `draft.name` state after a successful add does not, by
 * itself, change what an already-mounted `<input>` is showing. `resetKey`
 * is the same escape hatch `CalendarFeedsView.tsx`'s own create form already
 * uses (`key={resetKey === undefined ? 'name' : `name-${resetKey}`}`) —
 * bump it and the field remounts empty. The type picker needs no such thing
 * because `InlineSelect` is controlled; the choice editor needs none either,
 * because emptying `draft.choices` simply removes its rows from the list.
 *
 * ⚠️ WHICH ROW'S CHOICE EDITOR JUST GREW A ROW IS THIS FILE'S OWN STATE, NOT
 * A PROP. At most one "add choice" is ever in flight, exactly like
 * `openColour` — but unlike `openColour` (shared with every OTHER pane's
 * dots, so it has to live in the container), nothing outside this pane cares
 * which field's editor most recently grew a row, so it costs nothing to keep
 * it local rather than threading a prop through `SpaceSettingsView` for a
 * fact only this file ever reads.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { useCoarsePointer } from './pointer';
import { useSpaceSettingsPhone } from './phone';
import { useNameDrafts } from './nameDrafts';
import { ChoiceEditor } from './ChoiceEditor';
import { InlineSelect } from './InlineSelect';
import type {
  ColourText,
  ColourValue,
  FieldChoice,
  FieldRow,
  FieldTemplateButton,
  FieldType,
  FieldsText,
  Option,
  PaletteSwatch,
  SpaceSettingsCaps,
} from './types';

/** Which field's choice editor (or the draft's) just grew a row, and at which index. */
interface FocusChoice {
  owner: number | 'draft';
  index: number;
}

export interface FieldDraft {
  name: string;
  type: FieldType;
  choices: FieldChoice[];
}

export interface FieldsPaneProps {
  rows: FieldRow[];
  templates: FieldTemplateButton[];
  fieldTypes: Option[];
  canEdit: boolean;
  draft: FieldDraft;
  text: FieldsText;
  colourText: ColourText;
  palette: PaletteSwatch[];
  defaultColour: string;
  caps: SpaceSettingsCaps;
  /** The shared colour-popover slot's key, or null when none is open. */
  openColour: string | null;
  /** `text.warn.needsChoices` — see `ChoiceEditor`'s own docblock on why this one refusal is drawn in place rather than as a container toast. */
  needsChoicesText: string;
  /** Bumped by the container after a successful field add, so the uncontrolled name field remounts empty — see this file's own docblock. */
  draftResetKey?: number;
  /**
   * Per existing field, bumped by the container to re-seed that field's choice
   * label boxes from `row.choices` — see `ChoiceEditor`'s own `resetKey`
   * docblock. Keyed by field id because only one editor at a time is ever
   * being put back.
   */
  choicesResetKeys?: Record<number, number>;
  icon: (glyph: string) => React.ReactNode;
  renderCustom?: (hex: string, onPick: (hex: string) => void) => React.ReactNode;
  onRename: (id: number, name: string) => void;
  onChoices: (id: number, choices: FieldChoice[]) => void;
  onDelete: (id: number) => void;
  onTemplate: (key: string) => void;
  onDraft: (patch: Partial<FieldDraft>) => void;
  onAdd: () => void;
  onColourOpen: (key: string, domId: string) => void;
  onColourClose: (domId: string, restoreFocus: boolean) => void;
  testID?: string;
}

function blankChoice(defaultColour: string): FieldChoice {
  return { label: '', colour: { hex: defaultColour, colored: false } };
}

function withLabel(choices: FieldChoice[], index: number, label: string): FieldChoice[] {
  return choices.map((choice, i) => (i === index ? { ...choice, label } : choice));
}

function withColour(choices: FieldChoice[], index: number, value: ColourValue): FieldChoice[] {
  return choices.map((choice, i) => (i === index ? { ...choice, colour: value } : choice));
}

function withClearedColour(choices: FieldChoice[], index: number, defaultColour: string): FieldChoice[] {
  return withColour(choices, index, { hex: defaultColour, colored: false });
}

export function FieldsPane(props: FieldsPaneProps): React.ReactElement {
  const onPhone = useSpaceSettingsPhone() !== null;
  const tokens = useTokens();
  const coarse = useCoarsePointer();
  const [focusChoice, setFocusChoice] = React.useState<FocusChoice | null>(null);
  const [hoveredTemplate, setHoveredTemplate] = React.useState<string | null>(null);
  const [hoveredRemove, setHoveredRemove] = React.useState<number | null>(null);
  const [addHovered, setAddHovered] = React.useState(false);
  const names = useNameDrafts();

  /**
   * Does this field's row hold the one open colour popover? Every dot in a
   * field's choice editor wears `` `field-${id}-choice-${index}` `` — see
   * `ChoiceEditor`'s own `keyPrefix` docblock — so the row that has to be
   * raised above the rows after it is the one whose prefix matches. See
   * `ColourDot.tsx` on why raising it is not optional under react-native-web.
   */
  function holdsOpenColour(id: number): boolean {
    return props.openColour !== null && props.openColour.startsWith(`field-${id}-choice-`);
  }

  const openInThisPane = props.rows.some((row) => holdsOpenColour(row.id));

  const styles = StyleSheet.create({
    // ⚠️ ALWAYS `display: 'none'`. `app.css:18202`'s
    // `.tasks-settings-tabs.is-tabbed .tasks-settings-pane > .tasks-team-heading`
    // hides this heading the moment `wireTabs()` runs — which this page does
    // unconditionally, having no no-script state (checklist item 21), so the
    // heading is as invisible (and, `display: none` being what it is, as
    // absent from the accessibility tree) on the live Blade page today as it
    // is here. It is still RENDERED rather than omitted only because Blade's
    // own JS toggles a class rather than removing the element — reproduced
    // faithfully, not improved on.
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
    hintTight: {
      marginBottom: 5.6,
    },
    // `.tasks-field-templates` (app.css:10568-10573).
    templates: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6.4,
      marginTop: 1.6,
      marginBottom: 8.8,
    },
    // The ghost/sm button `.nl-btn.nl-btn-ghost.nl-btn-sm.tasks-field-template`
    // (`Button.tsx`'s own ghost/sm geometry).
    template: {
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
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
    },
    // `.nl-btn-ghost:hover` (`dispatch-shell.css:249`) — border colour; gated
    // on `!added` since an already-added template is `aria-disabled` (see the
    // ref callback above) and should show no hover affordance. `color: ink`
    // is a no-op here since `templateText` already rests at `tokens.ink`
    // rather than Blade's `--ink-soft` (a pre-existing gap, out of scope), and
    // `translateY(-1px)` has no portable spelling and is dropped.
    templateHovered: {
      borderColor: tokens.faint,
    },
    // `.tasks-field-template[aria-disabled="true"]` (app.css:10578-10581).
    templateOn: {
      opacity: 0.5,
    },
    templateText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      lineHeight: 16.4,
      color: tokens.ink,
    },
    // `.tasks-member-list` (app.css:4508-4515).
    //
    // ⚠️ `zIndex` WHILE ONE OF THIS PANE'S DOTS IS OPEN — see `ColourDot.tsx`'s
    // own note on react-native-web's `position: relative; z-index: 0` base
    // `View` style, which makes every pill and every block on this pane its own
    // stacking context. Without this the "add a field" form below paints over a
    // palette opened on a choice inside the list.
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
    // `.tasks-member--stacked` (app.css:10589-10598).
    rowStacked: {
      flexWrap: 'wrap',
      borderRadius: 12,
      paddingVertical: 6.4,
      paddingHorizontal: 8,
      width: '100%',
      maxWidth: 420,
    },
    name: {
      minWidth: 90,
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
    // `.tasks-label-scope` (app.css:11859-11868).
    typeChip: {
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 999,
      paddingVertical: 1.6,
      paddingHorizontal: 7.2,
    },
    typeChipText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.4,
      letterSpacing: 0.6,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    // `.tasks-member-remove` (app.css:4530-4543) is a 16px disc, grown to 40
    // by `app.css:11257/11352-11366` on a COARSE POINTER ONLY — see
    // `./pointer`.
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
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      color: tokens.faint,
    },
    // `.tasks-settings-add` (app.css:10516-10530) + its 640px stack
    // (app.css:10747-10754).
    add: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'flex-start',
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
    // `.nl-btn-primary:hover` (`dispatch-shell.css:222-227`) — a darker fill;
    // text stays `--on-accent`, and `translateY(-1px)` is dropped (no
    // portable spelling), the same reasoning `LabelsPane.tsx`'s own add
    // button records.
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

  function onDraftType(nextType: FieldType): void {
    if (nextType === 'select' && props.draft.choices.length === 0) {
      props.onDraft({ type: nextType, choices: [blankChoice(props.defaultColour)] });

      return;
    }

    props.onDraft({ type: nextType });
  }

  const nameKey = props.draftResetKey === undefined ? 'field-draft-name' : `field-draft-name-${props.draftResetKey}`;

  return (
    <View testID={props.testID}>
      {/* Phone: the bar names the page, with its icon — no lone icon over the copy. */}
      {onPhone ? null : (
        <Text role="heading" aria-level={2} style={styles.heading}>
          {props.icon('fa-list-check')}
          {props.text.heading}
        </Text>
      )}
      <Text style={styles.hint}>{props.text.hint}</Text>

      {props.canEdit && props.templates.length > 0 && (
        <>
          <Text style={[styles.hint, styles.hintTight]}>{props.text.templatesHint}</Text>

          <View style={styles.templates}>
            {props.templates.map((template) => {
              const added = template.addedAs !== null;

              return (
                <Pressable
                  key={template.key}
                  ref={(node) => {
                    // ⚠️ `disabled`/`accessibilityState.disabled` BOTH FAIL
                    // HERE, MEASURED, NOT ASSUMED. `disabled` reaches
                    // `aria-disabled` but this control's `role="button"`
                    // renders a REAL `<button>`
                    // (`AccessibilityUtil.propsToAccessibilityComponent`),
                    // and react-native-web's own `createDOMProps` then
                    // "enhances with native semantics" — it sets the DOM
                    // `disabled` property too, on every `button`/`form`/
                    // `input`/`select`/`textarea` host
                    // (`node_modules/react-native-web/dist/modules/
                    // createDOMProps/index.js:314-318`), which drops the
                    // button from the tab order regardless of a `tabIndex`
                    // override — the opposite of checklist item 20.
                    // `accessibilityState.disabled` fails the OTHER way: our
                    // own `Pressable` wrapper (`packages/ui/primitives.tsx`)
                    // reads only `checked`/`expanded`/`selected` off that
                    // object and never forwards `disabled` at all, so it is
                    // silently inert — no `aria-disabled`, nothing. Setting
                    // the attribute through the ref is the same escape hatch
                    // `primitives.tsx`'s own `useTitledRef` already uses for
                    // `title`, for the identical reason: a real DOM feature
                    // with no forwarded prop. Guarded with `?.` exactly as
                    // `SectionNote.tsx`'s own DOM-reaching refs are, so a
                    // native ref (which has neither method) makes this a
                    // no-op rather than a crash.
                    const el = node as unknown as { setAttribute?: (name: string, value: string) => void; removeAttribute?: (name: string) => void } | null;

                    if (added) el?.setAttribute?.('aria-disabled', 'true');
                    else el?.removeAttribute?.('aria-disabled');
                  }}
                  role="button"
                  accessibilityLabel={template.label}
                  title={template.addedTitle ?? undefined}
                  tabIndex={0}
                  style={[
                    styles.template,
                    !added && hoveredTemplate === template.key && styles.templateHovered,
                    added && styles.templateOn,
                  ]}
                  onPress={added ? undefined : () => props.onTemplate(template.key)}
                  onHoverIn={() => setHoveredTemplate(template.key)}
                  onHoverOut={() => setHoveredTemplate((current) => (current === template.key ? null : current))}
                  testID={props.testID === undefined ? undefined : `${props.testID}-template-${template.key}`}
                >
                  <Text style={styles.templateText}>
                    {props.icon(added ? 'fa-check' : 'fa-plus')}
                    {template.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      <View id="tasks-field-list" style={styles.list}>
        {props.rows.length === 0 && <Text style={styles.empty}>{props.text.empty}</Text>}

        {props.rows.map((row) => {
          const focusIndex = focusChoice?.owner === row.id ? focusChoice.index : null;

          return (
            <View
              key={row.id}
              style={[
                styles.row,
                props.canEdit && row.isSelect && styles.rowStacked,
                holdsOpenColour(row.id) && styles.rowRaised,
              ]}
              dataSet={{ fieldId: row.id }}
            >
              {props.canEdit ? (
                <TextInput
                  key={names.resetKey(row.id)}
                  defaultValue={row.name}
                  maxLength={props.caps.fieldName}
                  accessibilityLabel={props.text.nameLabel}
                  onChangeText={names.track(row.id)}
                  onBlur={() => names.commit(row.id, row.name, (said) => props.onRename(row.id, said))}
                  style={styles.name}
                  testID={props.testID === undefined ? undefined : `${props.testID}-name-${row.id}`}
                />
              ) : (
                <Text style={styles.nameStatic}>{row.name}</Text>
              )}

              <View style={styles.typeChip}>
                <Text style={styles.typeChipText}>{row.typeLabel}</Text>
              </View>

              {props.canEdit && row.isSelect && (
                <ChoiceEditor
                  choices={row.choices}
                  text={props.text}
                  colourText={props.colourText}
                  palette={props.palette}
                  defaultColour={props.defaultColour}
                  caps={props.caps}
                  openColour={props.openColour}
                  keyPrefix={`field-${row.id}`}
                  protectLast
                  focusIndex={focusIndex}
                  resetKey={props.choicesResetKeys?.[row.id]}
                  needsChoicesText={props.needsChoicesText}
                  icon={props.icon}
                  renderCustom={props.renderCustom}
                  onLabel={(i, label) => props.onChoices(row.id, withLabel(row.choices, i, label))}
                  onColour={(i, value) => props.onChoices(row.id, withColour(row.choices, i, value))}
                  onClearColour={(i) => props.onChoices(row.id, withClearedColour(row.choices, i, props.defaultColour))}
                  onRemove={(i) => props.onChoices(row.id, row.choices.filter((_, index) => index !== i))}
                  onAdd={() => {
                    const next = [...row.choices, blankChoice(props.defaultColour)];

                    props.onChoices(row.id, next);
                    setFocusChoice({ owner: row.id, index: next.length - 1 });
                  }}
                  onColourOpen={props.onColourOpen}
                  onColourClose={props.onColourClose}
                  testID={props.testID === undefined ? undefined : `${props.testID}-choices-${row.id}`}
                />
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
            placeholder={props.text.namePlaceholder}
            placeholderTextColor={tokens.faint}
            maxLength={props.caps.fieldName}
            onChangeText={(next) => props.onDraft({ name: next })}
            style={styles.addInput}
            testID={props.testID === undefined ? undefined : `${props.testID}-draft-name`}
          />

          <InlineSelect
            value={props.draft.type}
            options={props.fieldTypes}
            accessibilityLabel={props.text.typeLabel}
            dropUp
            onChange={(next) => onDraftType(next as FieldType)}
            testID={props.testID === undefined ? undefined : `${props.testID}-draft-type`}
          />

          {props.draft.type === 'select' && (
            <ChoiceEditor
              choices={props.draft.choices}
              text={props.text}
              colourText={props.colourText}
              palette={props.palette}
              defaultColour={props.defaultColour}
              caps={props.caps}
              openColour={props.openColour}
              keyPrefix="field-draft"
              protectLast={false}
              focusIndex={focusChoice?.owner === 'draft' ? focusChoice.index : null}
              needsChoicesText={props.needsChoicesText}
              icon={props.icon}
              renderCustom={props.renderCustom}
              onLabel={(i, label) => props.onDraft({ choices: withLabel(props.draft.choices, i, label) })}
              onColour={(i, value) => props.onDraft({ choices: withColour(props.draft.choices, i, value) })}
              onClearColour={(i) =>
                props.onDraft({ choices: withClearedColour(props.draft.choices, i, props.defaultColour) })
              }
              onRemove={(i) =>
                props.onDraft({ choices: props.draft.choices.filter((_, index) => index !== i) })
              }
              onAdd={() => {
                const next = [...props.draft.choices, blankChoice(props.defaultColour)];

                props.onDraft({ choices: next });
                setFocusChoice({ owner: 'draft', index: next.length - 1 });
              }}
              onColourOpen={props.onColourOpen}
              onColourClose={props.onColourClose}
              testID={props.testID === undefined ? undefined : `${props.testID}-draft-choices`}
            />
          )}

          <Pressable
            role="button"
            accessibilityLabel={props.text.add}
            style={[styles.addButton, addHovered && styles.addButtonHovered]}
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
