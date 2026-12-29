/**
 * "What a section is for" — written once, on this screen alone. The React
 * reading of `section-note.blade.php`'s `variant === 'settings'` branch and
 * of `resources/js/app/section-note.js` in full (checklist items 54-61a).
 *
 * ⚠️ `editing` IS A PROP, NOT LOCAL STATE — the same "the container cannot
 * dismiss state it cannot see" rule `FocusView.tsx`'s "Not now" panel
 * documents for itself. Which section's note (if any) is open lives above
 * this component, one level per row.
 *
 * ⚠️ BLUR ALWAYS DECIDES SAVE VS. NOTHING, NEVER THE CALLER. `noteToSave()`
 * (`section-note.js:51-56`) is reproduced here as a plain trim-and-compare:
 * an unchanged blur calls `onCancel()` (close, no request) and a changed one
 * calls `onSave(next)` — the same "third value" the vanilla file's own
 * docblock argues for, just expressed as two callbacks instead of an
 * `undefined`.
 *
 * ⚠️ ⌘/CTRL+ENTER AND ESCAPE ARE THE ONE PLACE IN THIS PAGE'S TIER A THAT
 * NEEDS A KEYDOWN `@piju/ui`'s `TextInput` DOES NOT EXPOSE. Its wrapper
 * (`packages/ui/primitives.tsx`) forwards `onChangeText`/`onSubmitEditing`/
 * `onFocus`/`onBlur` but not `onKeyPress`, and react-native-web's own
 * `TextInput` never fires `onSubmitEditing` for a multiline field unless
 * `blurOnSubmit` is set — also not forwarded — so there is no prop path to a
 * bare Enter vs. a ⌘/Ctrl one. This file reaches the field's own DOM node
 * through its `ref` — exactly the idiom `ScheduleCalendar.tsx`'s roving grid
 * already uses to call `.focus()` — and binds `keydown` there directly
 * (never on `document`, so this is the field's own event, not a delegated
 * one). On a native renderer the ref exposes none of `setSelectionRange`/
 * `addEventListener`, so every call below is optional-chained and the whole
 * effect is a silent no-op there — which is the right answer, since a phone
 * has no Escape key and no ⌘/Ctrl+Enter chord to lose.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '../../tokens';
import type { SectionNoteText } from '@piju/ui/components/app/spaceSettings/types';

/**
 * What this file reaches into the editing field for, beyond `@piju/ui`'s own
 * props — never named as a DOM type, and every member optional so a native
 * ref (which has none of them) makes every call below a no-op.
 */
interface NoteField {
  value?: string;
  setSelectionRange?: (start: number, end: number) => void;
  addEventListener?: (type: 'keydown', listener: (event: KeyboardEvent) => void) => void;
  removeEventListener?: (type: 'keydown', listener: (event: KeyboardEvent) => void) => void;
}

export interface SectionNoteProps {
  description: string;
  editable: boolean;
  max: number;
  editing: boolean;
  text: SectionNoteText;
  /**
   * ⚠️ NOT IN THE FIXED CONTRACT TABLE (§4.1 lists no `icon` for this file) —
   * added, optional, so the "add a description" glyph (`fa-align-left`,
   * `section-note.blade.php:87`) can be the product's real Font Awesome mark
   * rather than a placeholder character. `SectionsPane` already receives an
   * `icon` prop for its own rows; forwarding the same function here is a
   * one-line change there. Omit it and a plain glyph is drawn instead — never
   * a missing button.
   */
  icon?: (glyph: string) => React.ReactNode;
  onOpen: () => void;
  onSave: (next: string) => void;
  onCancel: () => void;
  testID?: string;
}

export function SectionNote(props: SectionNoteProps): React.ReactElement | null {
  const tokens = useTokens();
  const fieldRef = React.useRef<NoteField | null>(null);
  const [addHovered, setAddHovered] = useState(false);
  const [openHovered, setOpenHovered] = useState(false);

  const styles = StyleSheet.create({
    // `.tasks-settings-row .tasks-section-note` (app.css:1219-1229).
    row: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 5.6,
      flexShrink: 0,
      paddingLeft: 35.2,
    },
    // `.tasks-section-note-text` (app.css:1242-1259) — `font: inherit`, i.e.
    // this product's own base face, `--font-sans`.
    openText: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17,
      color: tokens.muted,
    },
    // `button.tasks-section-note-text:hover`/`:focus-visible` (`app.css:1292-1293`)
    // — colour only. This control is a `<Text role="button">`, not a
    // `Pressable`, so it takes `onPointerEnter`/`onPointerLeave` directly
    // (`packages/ui/primitives.tsx`'s `TextProps`, forwarded since this batch:
    // `Text` used to type-check the pair and drop them, the same silent-prop
    // failure its own docblock records — this was the control that found it).
    openTextHovered: {
      color: tokens.ink,
    },
    // `.tasks-section-note-add` (app.css:1268-1282).
    add: {
      width: 17.6,
      height: 17.6,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // The whole content is the icon glyph, so it needs its own `lineHeight`
    // (there was none) — changing `fontFamily` moves the glyph inside its line
    // box otherwise, per this batch's font-token rule.
    addGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 11.5,
      color: tokens.faint,
    },
    // `.tasks-section-note-add:hover` (`app.css:1314`) — colour only.
    addGlyphHovered: {
      color: tokens.accent,
    },
    // `.tasks-section-note-field` (app.css:1291-1309) — `font: inherit`, same
    // base face as `openText` above.
    field: {
      flex: 1,
      minWidth: 0,
      paddingVertical: 4,
      paddingHorizontal: 5.6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.accent,
      borderRadius: 4.8,
      backgroundColor: tokens.surface,
      color: tokens.ink,
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17,
      outlineStyle: 'none',
    },
    // `.tasks-section-note-text` again — the read-only, non-editable arm draws
    // the same class, hence the same base face.
    viewer: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17,
      color: tokens.muted,
    },
  });

  function commit(): void {
    const said = (fieldRef.current?.value ?? '').trim();
    const was = props.description.trim();

    if (said === was) {
      props.onCancel();

      return;
    }

    props.onSave(said);
  }

  // Seed the cursor at the end (checklist item 54) and bind the field's own
  // ⌘/Ctrl+Enter and Escape handling, for exactly as long as this row is
  // being edited.
  React.useLayoutEffect(() => {
    if (!props.editing) return undefined;

    const node = fieldRef.current;

    if (node === null) return undefined;

    const end = (node.value ?? '').length;

    node.setSelectionRange?.(end, end);

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        props.onCancel();

        return;
      }

      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        commit();
      }
    }

    node.addEventListener?.('keydown', onKeyDown);

    return () => node.removeEventListener?.('keydown', onKeyDown);
    // `commit`/`props` are recreated every render; this effect's own job is
    // "bind for the lifetime of `editing`", not "resync on every prop churn".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.editing]);

  if (!props.editable) {
    // Nothing written and no edit right: nothing is drawn at all (item 61).
    if (props.description === '') return null;

    return (
      <Text style={styles.viewer} testID={props.testID}>
        {props.description}
      </Text>
    );
  }

  if (props.editing) {
    return (
      <View style={styles.row} testID={props.testID}>
        <TextInput
          ref={(node) => {
            // `HTMLElement` (what `TextInput`'s own ref forwards) has neither
            // `.value` nor `.setSelectionRange` in its declared type — the
            // double cast through `unknown` is what lets this file ask for
            // them without naming the DOM type it is casting away from.
            fieldRef.current = node as unknown as NoteField | null;
          }}
          multiline
          numberOfLines={2}
          autoFocus
          defaultValue={props.description}
          placeholder={props.text.placeholder}
          placeholderTextColor={tokens.faint}
          maxLength={props.max}
          accessibilityLabel={props.text.open}
          onBlur={commit}
          style={styles.field}
          testID={props.testID === undefined ? undefined : `${props.testID}-field`}
        />
      </View>
    );
  }

  const blank = props.description === '';

  return (
    <View style={styles.row} testID={props.testID}>
      {blank ? (
        <Pressable
          role="button"
          accessibilityLabel={props.text.add}
          title={props.text.add}
          style={styles.add}
          onPress={props.onOpen}
          onHoverIn={() => setAddHovered(true)}
          onHoverOut={() => setAddHovered(false)}
          testID={props.testID === undefined ? undefined : `${props.testID}-add`}
        >
          <Text style={[styles.addGlyph, addHovered && styles.addGlyphHovered]}>
            {props.icon !== undefined ? props.icon('fa-align-left') : '+'}
          </Text>
        </Pressable>
      ) : (
        <Text
          role="button"
          accessibilityLabel={props.text.open}
          style={[styles.openText, openHovered && styles.openTextHovered]}
          onPress={props.onOpen}
          onPointerEnter={() => setOpenHovered(true)}
          onPointerLeave={() => setOpenHovered(false)}
          testID={props.testID === undefined ? undefined : `${props.testID}-open`}
        >
          {props.description}
        </Text>
      )}
    </View>
  );
}
