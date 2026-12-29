/**
 * A dropdown field's own list of choices — one row per answer, each with a
 * colour, a label and a remove button, plus an "add choice" row at the foot.
 * The React reading of `resources/views/app/partials/choice-editor.blade.php`
 * and of `space-settings.js`'s `choiceAction()` (`:475-565`), checklist items
 * 9, 11-14.
 *
 * ⚠️ THIS FILE DOES NOT OWN THE ARRAY. `choices` is read-only here; every
 * mutation — add a row, change a label, pick or clear a colour, remove a
 * row — is reported upward through one of the five callbacks and it is the
 * CALLER's job (`FieldsPane`, for either an existing field's row or the
 * "add a field" draft) to compute the next array and hand it back down as a
 * new `choices` prop. This is what lets the SAME component serve both an
 * existing field (which saves on every change, and refuses to go below one
 * choice) and the draft form's own editor (which saves nothing until the
 * whole field is submitted, and has no floor at all) — see `protectLast`.
 *
 * ⚠️ RENAMING A CHOICE SUCH THAT AN EXISTING ANSWER IS DROPPED IS NOT THIS
 * FILE'S CONFIRM TO ASK. `onLabel`/`onRemove` simply report the choice the
 * reader is done editing; comparing that against what the server has already
 * accepted, and asking before an answer already in use quietly disappears
 * (checklist item 10), needs the container's own baseline — the same "no
 * confirm dialog here" rule `SectionsPane.tsx`/`LabelsPane.tsx` state for
 * their own deletes.
 *
 * ⚠️ THE LAST-CHOICE REFUSAL IS DIFFERENT: IT NEEDS NO ROUND TRIP, SO IT IS
 * THIS FILE'S OWN JOB (checklist item 12). `space-settings.js:534-538`
 * refuses the removal — and warns — client-side, before the row is even
 * taken out of the DOM, because a field left with a stored answer and no
 * matching choice is a state the server would refuse anyway; `protectLast`
 * (true for an existing field's editor, false for the draft's, mirroring
 * `choiceAction()`'s own `fieldRow` check) is what tells this file which rule
 * applies. The warning is drawn in place — `needsChoicesText` — rather than
 * through the container's toast, because this is the one refusal on the whole
 * screen that never leaves this component to be decided.
 *
 * ⚠️ `keyPrefix` NAMESPACES THE COLOUR POPOVER. `openColour` is one slot
 * shared by every dot on the whole screen (`SectionsPane.tsx`'s own docblock
 * says so), and this component may be mounted more than once at once — one
 * editor per existing SELECT field, plus the draft's own — so a bare
 * `choice-${index}` key would collide across them. The caller passes a
 * prefix unique to its own row (a field's id, or `'new'` for the draft).
 *
 * ⚠️ EVERY LABEL BOX IS UNCONTROLLED, SO PUTTING ONE BACK MEANS REMOUNTING IT
 * — `resetKey`. `TextInput` is seeded once from `defaultValue`
 * (`@piju/ui`'s own rule), so a caller that decides NOT to keep what was
 * typed — the container declining "these answers will be lost", where Blade
 * reloads the whole document to put the row back — has nothing else to write
 * to. Bumping `resetKey` rebuilds this editor's row keys, and each box comes
 * back showing the `choices` entry it is drawn from. The caller bumps it on
 * an accepted save too, so the boxes agree with the array either way.
 *
 * ⚠️ "ADD" FOCUSES THE NEW ROW BY MOUNTING IT WITH `autoFocus`, NOT BY
 * READING BACK A DOM NODE. `focusIndex` is the caller's way of saying which
 * row, if any, was JUST added — React only honours `autoFocus` on a node's
 * first mount, so this only does anything useful the one render where the
 * newly appended row is genuinely new to the tree, which is exactly the
 * render a caller sets `focusIndex` on.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { ColourDot } from '../../../../../resources/js/ui/app/spaceSettings/ColourDot';
import { useNameDrafts } from './nameDrafts';
import type { ColourText, ColourValue, FieldChoice, FieldsText, PaletteSwatch, SpaceSettingsCaps } from './types';

export interface ChoiceEditorProps {
  choices: FieldChoice[];
  text: FieldsText;
  colourText: ColourText;
  palette: PaletteSwatch[];
  defaultColour: string;
  caps: SpaceSettingsCaps;
  /** The shared colour-popover slot's key, or null when none is open. */
  openColour: string | null;
  /** Namespaces this editor's colour-popover keys/DOM ids among possibly several on the screen. */
  keyPrefix: string;
  /** True for an existing field's editor (checklist item 12's floor); false for the "add a field" draft, which has none. */
  protectLast?: boolean;
  /** The row just appended by a press of "add", or null. See this file's own docblock on why this drives `autoFocus` rather than an imperative focus call. */
  focusIndex: number | null;
  /**
   * Bumped by the container to re-seed every label box in THIS editor from
   * `choices` — see this file's own docblock on why an uncontrolled field
   * needs it.
   */
  resetKey?: number;
  /** `text.warn.needsChoices` — drawn in place when a removal is refused; see this file's own docblock on why this one refusal is not a container toast. */
  needsChoicesText: string;
  icon: (glyph: string) => React.ReactNode;
  renderCustom?: (hex: string, onPick: (hex: string) => void) => React.ReactNode;
  onLabel: (index: number, label: string) => void;
  onColour: (index: number, value: ColourValue) => void;
  onClearColour: (index: number) => void;
  onRemove: (index: number) => void;
  onAdd: () => void;
  onColourOpen: (key: string, domId: string) => void;
  onColourClose: (domId: string, restoreFocus: boolean) => void;
  testID?: string;
}

export function ChoiceEditor(props: ChoiceEditorProps): React.ReactElement {
  const tokens = useTokens();
  const [warned, setWarned] = React.useState(false);
  // One key per row covers both the uncolour AND remove buttons on that row,
  // since only one control can be under the pointer at a time.
  const [hoveredSmall, setHoveredSmall] = useState<string | null>(null);
  const [addHovered, setAddHovered] = useState(false);
  const labels = useNameDrafts();
  const openInThisEditor =
    props.openColour !== null && props.openColour.startsWith(`${props.keyPrefix}-choice-`);

  // A refusal is only worth showing until the array changes for some other
  // reason (a row goes, a row is added) — never left standing forever.
  React.useEffect(() => {
    setWarned(false);
  }, [props.choices.length]);

  const styles = StyleSheet.create({
    // `.tasks-choice-editor` (app.css:10609-10613).
    editor: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: '100%',
      minWidth: 0,
      marginTop: 4.8,
    },
    // `.tasks-choice-list` (app.css:10617-10623).
    //
    // ⚠️ `zIndex` WHILE ONE OF THIS EDITOR'S DOTS IS OPEN — see `ColourDot.tsx`
    // on react-native-web's `position: relative; z-index: 0` base `View` style.
    // Without it the "add a choice" button below paints over a palette opened
    // on the last choice.
    list: {
      gap: 4.8,
      zIndex: openInThisEditor ? 30 : 0,
    },
    // `.tasks-choice` (app.css:10625-10628).
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
    },
    rowRaised: {
      zIndex: 30,
    },
    // `.tasks-choice-label` (app.css:10645-10653).
    label: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      paddingVertical: 4.8,
      paddingHorizontal: 8,
      borderRadius: 9,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      color: tokens.ink,
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      outlineStyle: 'none',
    },
    // `.tasks-choice-remove`, `.tasks-choice-uncolor` (app.css:10655-10665).
    smallButton: {
      flexShrink: 0,
      paddingVertical: 3.2,
      paddingHorizontal: 4.8,
      borderRadius: 7,
    },
    // `.tasks-choice-remove:hover, .tasks-choice-uncolor:hover` (`:11229-11230`)
    // — ONE shared rule for both buttons: a brick wash and brick text, not just
    // a danger tint on remove alone.
    smallButtonHovered: {
      backgroundColor: tokens['brick-tint'],
    },
    smallButtonGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      color: tokens.muted,
    },
    smallButtonGlyphHovered: {
      color: tokens.brick,
    },
    smallButtonGlyphDanger: {
      color: tokens.brick,
    },
    // `.tasks-choice-add` (app.css:10670-10679).
    add: {
      alignSelf: 'flex-start',
      marginTop: 5.6,
      paddingVertical: 4,
      paddingHorizontal: 8.8,
      borderRadius: 9,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: tokens.line,
    },
    // `.tasks-choice-add:hover` (`:11243`) — border only; the text below picks
    // up its own colour half.
    addHovered: {
      borderColor: tokens.muted,
    },
    addText: {
      flexDirection: 'row',
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      color: tokens.muted,
    },
    addTextHovered: {
      color: tokens.ink,
    },
    warn: {
      marginTop: 4.8,
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens['brick-ink'],
    },
  });

  function colourKey(index: number): string {
    return `${props.keyPrefix}-choice-${index}`;
  }

  function colourDomId(index: number): string {
    return `tasks-choice-colour-${props.keyPrefix}-${index}`;
  }

  function tryRemove(index: number): void {
    if (props.protectLast === true && props.choices.length < 2) {
      setWarned(true);

      return;
    }

    setWarned(false);
    props.onRemove(index);
  }

  return (
    <View style={styles.editor} testID={props.testID}>
      <View style={styles.list}>
        {props.choices.map((choice, index) => {
          const key = colourKey(index);
          const domId = colourDomId(index);

          return (
            <View
              key={`${props.resetKey ?? 0}-${index}`}
              style={[styles.row, props.openColour === key && styles.rowRaised]}
              dataSet={{ choice: '' }}
            >
              <ColourDot
                value={choice.colour}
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
                onPick={(hex) => props.onColour(index, { hex, colored: true })}
                onClose={(restoreFocus) => props.onColourClose(domId, restoreFocus)}
                onKeyDown={() => undefined}
                testID={props.testID === undefined ? undefined : `${props.testID}-colour-${index}`}
              />

              {choice.colour.colored === true && (
                <Pressable
                  role="button"
                  accessibilityLabel={props.text.clearColour}
                  title={props.text.clearColour}
                  style={[styles.smallButton, hoveredSmall === `uncolor-${index}` && styles.smallButtonHovered]}
                  onPress={() => props.onClearColour(index)}
                  onHoverIn={() => setHoveredSmall(`uncolor-${index}`)}
                  onHoverOut={() => setHoveredSmall((current) => (current === `uncolor-${index}` ? null : current))}
                  testID={props.testID === undefined ? undefined : `${props.testID}-uncolor-${index}`}
                >
                  <Text
                    style={[styles.smallButtonGlyph, hoveredSmall === `uncolor-${index}` && styles.smallButtonGlyphHovered]}
                  >
                    {props.icon('fa-droplet-slash')}
                  </Text>
                </Pressable>
              )}

              <TextInput
                key={labels.resetKey(index)}
                defaultValue={choice.label}
                maxLength={props.caps.choiceLabel}
                autoFocus={index === props.focusIndex}
                accessibilityLabel={props.text.choicesLabel}
                onChangeText={labels.track(index)}
                onBlur={() => labels.commit(index, choice.label, (said) => props.onLabel(index, said))}
                style={styles.label}
                testID={props.testID === undefined ? undefined : `${props.testID}-label-${index}`}
              />

              <Pressable
                role="button"
                accessibilityLabel={props.text.delete}
                style={[styles.smallButton, hoveredSmall === `remove-${index}` && styles.smallButtonHovered]}
                onPress={() => tryRemove(index)}
                onHoverIn={() => setHoveredSmall(`remove-${index}`)}
                onHoverOut={() => setHoveredSmall((current) => (current === `remove-${index}` ? null : current))}
                testID={props.testID === undefined ? undefined : `${props.testID}-remove-${index}`}
              >
                <Text style={[styles.smallButtonGlyph, styles.smallButtonGlyphDanger]}>{props.icon('fa-xmark')}</Text>
              </Pressable>
            </View>
          );
        })}
      </View>

      {warned && (
        <Text style={styles.warn} testID={props.testID === undefined ? undefined : `${props.testID}-warning`}>
          {props.needsChoicesText}
        </Text>
      )}

      <Pressable
        role="button"
        accessibilityLabel={props.text.addChoice}
        style={[styles.add, addHovered && styles.addHovered]}
        onPress={props.onAdd}
        onHoverIn={() => setAddHovered(true)}
        onHoverOut={() => setAddHovered(false)}
        testID={props.testID === undefined ? undefined : `${props.testID}-add`}
      >
        <Text style={[styles.addText, addHovered && styles.addTextHovered]}>
          {props.icon('fa-plus')}
          {props.text.addChoice}
        </Text>
      </Pressable>
    </View>
  );
}
