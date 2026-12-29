/**
 * The sigil completion menu — `@`, `#`, `/` and `>` — the Tier A twin of
 * `resources/views/app/partials/quick-add.blade.php:180`
 * (`<ul class="tasks-qa-menu" id="tasks-qa-menu" data-qa-menu role="listbox"
 * hidden></ul>`) and of `web/quickAdd/box.ts`'s own `drawMenu()`
 * (`:3847-3908`) and `optionsFor()` (`:3729-3800`), which is what actually
 * built the rows this file only draws.
 *
 * ⚠️ EMPTY MEANS ABSENT, NOT HIDDEN. The Blade toggled `hidden` on one `<ul>`
 * that box.ts kept rebuilding; this returns `null` when `options` is empty,
 * which is the same fact (nothing on screen, nothing in the tab order) drawn
 * the way a controlled React tree draws it. The composing box
 * (`QuickAddBox.tsx`) is what decides whether there is anything to pass —
 * see its own docblock.
 *
 * ⚠️ ONE NAME SHORT OF `QuickAddMenuProps`, AS `quickAddView.ts` DECLARES
 * IT. That interface carries `options`, `active`, `icon`, `onAccept` and
 * `onActivate`. This file needs one word it never hands a menu at all:
 * `quick_add_create_label` (":name", `QuickAddLabels.createLabel`), the one
 * row `optionsFor()` built by hand (`box.ts:3789-3796`) rather than reading
 * off the vocabulary — "Create the label «query»". Every panel in this
 * project takes `labels: Pick<QuickAddLabels, …>` (see `BoardPanelProps` and
 * its three siblings); the menu takes the one member it needs, extended
 * locally rather than by editing the contract.
 *
 * ⚠️ `icon` IS TAKEN AND NOT DRAWN, AND THAT IS THE REFERENCE
 * IMPLEMENTATION'S ANSWER, NOT AN OVERSIGHT. `drawMenu()` appended a colour
 * dot for a label row, a name and a hint — no Font Awesome mark anywhere in
 * the menu, on any row kind. The contract requires the channel on every view
 * in this family so that no component can quietly invent a Unicode stand-in
 * of its own (`QuickAddIcon`'s own docblock: three batches each invented one,
 * each a little differently); a menu that took an OPTIONAL icon would be the
 * fourth invention waiting to happen. It is threaded in and left unread until
 * this file grows a glyph here — there is no Blade left to wait on, as of
 * round 4b-ii (2026-09-18).
 *
 * ⚠️ ITS ROWS TAKE THE PRESS AT POINTER-DOWN, NEVER AT CLICK — `box.ts:3901`'s
 * own comment: *"By click the browser has already moved focus and taken the
 * caret out of the box, so the replacement would land nowhere."* That is
 * `@piju/ui`'s `PressableProps.onPressDown`, added in this round for this
 * row: it binds `mousedown` on the host node, `preventDefault()`s it so the
 * field behind keeps both its focus and its caret, and only then calls in.
 * `onPress` — a real `click`, fired after the blur that click's own mousedown
 * already caused — is the wrong half of the sequence and is deliberately not
 * used here.
 *
 * ⚠️ AND THE ROW IS OUT OF THE TAB ORDER, WHICH IS THE BLADE'S OWN SHAPE.
 * `drawMenu()` builds `<li role="option">` with no `tabindex`: the menu is
 * driven from the sentence field's own arrow keys and Enter, never by tabbing
 * into it. react-native-web's `Pressable` defaults to `tabIndex={0}`, so a
 * port that left it alone would put every offered row into the dialog's focus
 * trap — one Tab per person, label and space the parser happens to be
 * offering.
 */

import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import type { QuickAddLabels, QuickAddMenuProps } from './quickAddView';

export interface QuickAddMenuComponentProps extends QuickAddMenuProps {
  /** `QuickAddMenuProps` carries no `labels` — see this file's own docblock. */
  labels: Pick<QuickAddLabels, 'createLabel'>;
  testID?: string;
  /**
   * The DOM id of this list's own root, which the sentence field names in its
   * `aria-controls`.
   *
   * ⚠️ SEPARATE FROM `testID` ON PURPOSE. It used to be derived from it, and
   * since the host sets no `testID` both the id and the reference resolved to
   * `undefined` — agreeing with each other, passing the test that compared
   * them, and telling no screen reader anything. An ARIA relationship is
   * production behaviour; a test hook is not.
   */
  rootID?: string;
}

/** A `Label`'s six-digit hex, read off an `Option.item` only for a label row. */
function dotColor(kind: string, item: unknown): string | null {
  if (kind !== 'label' || item === null || typeof item !== 'object') {
    return null;
  }

  const color = (item as { color?: string | null }).color;

  return typeof color === 'string' && color !== '' ? color : null;
}

export function QuickAddMenu(props: QuickAddMenuComponentProps): React.ReactElement | null {
  const tokens = useTokens();

  const id = (suffix: string): string | undefined =>
    props.testID === undefined ? undefined : `${props.testID}-${suffix}`;

  const styles = StyleSheet.create({
    // `.tasks-qa-menu`.
    menu: {
      maxHeight: 320,
      paddingBlock: 5.6,
      paddingInline: 5.6,
      borderBottomWidth: 1,
      borderBottomColor: tokens.line,
    },
    // `.tasks-qa-option`.
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8.8,
      paddingBlock: 7.2,
      paddingInline: 8.8,
      borderRadius: 9,
    },
    optionActive: {
      backgroundColor: tokens['accent-tint'],
    },
    // "Create the label «x»" reads as an act rather than a choice.
    optionCreate: {
      // No background of its own — `.is-create` in the Blade only recolours
      // the text (`color: var(--accent-deep); font-weight: 600`).
    },
    dot: {
      width: 9.6,
      height: 9.6,
      borderRadius: 999,
      flexShrink: 0,
    },
    // `.tasks-qa-option > span` (the name).
    //
    // ⚠️ FINDING 2 (`QuickAddBox.tsx`'s own top docblock) — NEITHER `.tasks-
    // qa-option` (the `<li>`) NOR THIS `<span>` CARRIES A `line-height` RULE
    // IN `app-quick-add.css`, so both inherit the body's `1.5` like any other
    // paragraph text; a form control or an icon is the one that does NOT.
    // Measured before this fix: a menu row painted 31.4px tall where the
    // Blade's is 36 (`7.2` padding × 2 + a browser-default ~17, instead of
    // `7.2 × 2 + 21.6`).
    name: {
      flexShrink: 1,
      fontFamily: tokens['font-sans'],
      fontSize: 14.4,
      lineHeight: 21.6,
      color: tokens['ink-soft'],
    },
    nameActive: {
      color: tokens.ink,
    },
    nameCreate: {
      color: tokens['accent-deep'],
      fontWeight: '600',
    },
    // `.tasks-qa-option-hint` — same rule, same reason as `name` above.
    hint: {
      marginLeft: 'auto',
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      fontWeight: '600',
      lineHeight: 17.76,
      color: tokens.faint,
    },
  });

  if (props.options.length === 0) {
    return null;
  }

  return (
    <ScrollView role="listbox" testID={props.testID} id={props.rootID ?? id('root')} style={styles.menu}>
      {props.options.map((option, index) => {
        const active = index === props.active;
        const color = dotColor(option.kind, option.item);
        // ⚠️ THE `@` BELONGS TO A HANDLE, NOT TO EVERY HINT — `box.ts:3894`'s
        // own comment: a space row's hint is a workspace or a disambiguating
        // id, and "@#12" would read as somebody's name.
        const hintText = option.hint === '' ? '' : (option.kind === 'assignee' ? '@' + option.hint : option.hint);
        const nameText = option.create === true
          ? props.labels.createLabel.replace(':name', option.name)
          : option.name;

        return (
          <Pressable
            key={`${option.kind}:${index}:${option.name}`}
            role="option"
            accessibilityState={{ selected: active }}
            style={[styles.option, active && styles.optionActive]}
            // ⚠️ POINTER-DOWN, AND OUT OF THE TAB ORDER — both are this
            // file's own docblock, and both are `drawMenu()`'s shape.
            onPressDown={() => props.onAccept(index)}
            tabIndex={-1}
            onHoverIn={() => props.onActivate(index)}
            testID={id(`option-${index}`)}
          >
            {color !== null && <View style={[styles.dot, { backgroundColor: color }]} />}

            <Text
              numberOfLines={1}
              style={[styles.name, active && styles.nameActive, option.create === true && styles.nameCreate]}
            >
              {nameText}
            </Text>

            {hintText !== '' && (
              <Text numberOfLines={1} style={styles.hint}>
                {hintText}
              </Text>
            )}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
