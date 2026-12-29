/**
 * The `/system` list's own search box — the `tasks-usage-pick` form, drawn
 * with primitives instead of a real `<form>`.
 *
 * ⚠️ TIER A, SO THERE IS NO NAVIGATION HERE. The Blade form submitted a GET
 * request; this component only calls `onSearch(term)`, exactly once per
 * Enter or Go press, and leaves what that means — a full page load, a
 * `router.get`, a local filter — to the web container. See `TrashView.tsx`'s
 * own search field for the pattern this copies.
 *
 * ⚠️ UNCONTROLLED, LIKE EVERY `TextInput` IN THIS PRODUCT. Read through a ref
 * rather than a `value` prop — see `@piju/ui`'s own `TextInput` docblock for
 * why a controlled search box can drop a keystroke.
 *
 * ⚠️ `onDraft` IS FOR A SIBLING CONTROL, NOT FOR THIS BOX. A container that
 * draws another filter beside this one (a tier `<select>`, a workspace
 * picker) and re-queries on ITS OWN change needs whatever is typed here at
 * that moment, not the last term `onSearch` reported — the draft otherwise
 * lives only in the ref above and is invisible outside this file. Optional,
 * and called with the latest text right after the ref itself is updated, on
 * every keystroke; the caller keeps its own copy (see `AiUsage.tsx`'s
 * `searchDraft` ref) rather than this component exposing the ref directly.
 */

import React, { useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { FieldInput } from '@piju/ui/components/FieldInput';
import { useTokens } from '@piju/ui/tokens';

export interface SearchBarProps {
  label: string;
  defaultValue: string;
  placeholder: string;
  goLabel: string;
  maxLength?: number;
  onSearch: (term: string) => void;
  /** Fired on every keystroke, after the ref updates — see the file's own docblock. */
  onDraft?: (term: string) => void;
  testID?: string;
}

export function SearchBar(props: SearchBarProps): React.ReactElement {
  const tokens = useTokens();
  const draft = useRef(props.defaultValue);

  const submit = (): void => props.onSearch(draft.current);

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 10,
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
    },
    field: {
      fontFamily: tokens['font-sans'],
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 160,
      height: 32,
      paddingInline: 12,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      color: tokens.ink,
      fontSize: 13,
    },
    go: {
      height: 32,
      paddingInline: 14,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: tokens.accent,
    },
    // ⚠️ `.nl-btn-primary:hover` (dispatch-shell.css:221) — this box is the
    // same primary button the `/system` filter forms draw (`.tasks-usage-pick`'s
    // own "Go", `app.css`'s audit/usage filter forms), just inlined rather
    // than built on `Button.tsx`.
    goHovered: {
      backgroundColor: tokens['accent-deep'],
    },
    goText: {
      fontFamily: tokens['font-sans'],
      color: tokens['on-accent'],
      fontSize: 12.5,
      fontWeight: 700,
    },
  });

  return (
    <View style={styles.row} testID={props.testID}>
      <Text style={styles.label}>{props.label}</Text>

      <FieldInput
        defaultValue={props.defaultValue}
        onChangeText={(next) => {
          draft.current = next;
          props.onDraft?.(next);
        }}
        onSubmitEditing={submit}
        placeholder={props.placeholder}
        // ⚠️ `--faint`, NOT THE BROWSER'S DEFAULT derived from `color` above —
        // see `Field.tsx`'s identical note; Blade says `--faint` on every
        // field it draws (`app-drawer.css:3160` and its two neighbours).
        placeholderTextColor={tokens.faint}
        accessibilityLabel={props.label}
        maxLength={props.maxLength}
        style={styles.field}
      />

      <Pressable
        onPress={submit}
        style={(state) => [styles.go, state.hovered && styles.goHovered]}
        accessibilityLabel={props.goLabel}
      >
        <Text style={styles.goText}>{props.goLabel}</Text>
      </Pressable>
    </View>
  );
}
