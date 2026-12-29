/**
 * The Tabs pane — which of the board's optional views (Timeline, Notes,
 * Files, Activity) are turned on, beside the three that are always shown.
 * The React reading of `space-settings-body.blade.php:452-513` and of
 * `space-settings.js`'s `tabsAfterToggling()`/`view-toggle` branch
 * (`:672-676`), checklist item 19.
 *
 * ⚠️ THE EYE/EYE-SLASH CONTROL IS AN ICON BUTTON, NOT A SWITCH — Amendment 1
 * says so explicitly, over the other three single checkboxes on this screen
 * that DO become switches: `.tasks-icon-button`, `aria-pressed`, the same
 * shape `SectionsPane.tsx`'s own done-toggle draws. Swapping it is the
 * visual regression contract v2 §4.1 named before the amendment existed, and
 * the amendment repeats the exemption by name.
 *
 * ⚠️ A FIXED ROW (`SpaceTabs::FLOOR` — board/list/calendar) DRAWS NO CONTROL
 * AT ALL, not a disabled one. Blade's own comment at `:461-464` argues this
 * directly: a switch nobody can flip invites the support question a plain
 * "always shown" chip already answers. `row.fixed` decides which of the two
 * this file draws; there is no third state.
 *
 * ⚠️ THIS PANE SENDS NOTHING ITSELF. `onToggle(key)` reports which row was
 * pressed; the container is the one that knows the WHOLE ordered list has to
 * go in the POST body (`SpaceTabs::set()` posts every key, never a delta) —
 * this file only ever sees the read side of that list.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { useCoarsePointer } from './pointer';
import { useSpaceSettingsPhone } from './phone';
import { switchColours } from '@piju/ui/components/settings/Toggle';
import { Chip } from '../../system/Chip';
import type { ViewTabRow, ViewTabsText } from './types';

export interface ViewTabsPaneProps {
  rows: ViewTabRow[];
  text: ViewTabsText;
  icon: (glyph: string) => React.ReactNode;
  onToggle: (key: string) => void;
  testID?: string;
}

export function ViewTabsPane(props: ViewTabsPaneProps): React.ReactElement {
  const tokens = useTokens();
  const coarse = useCoarsePointer();
  const phone = useSpaceSettingsPhone() !== null;
  const [hoveredToggle, setHoveredToggle] = useState<string | null>(null);

  const styles = StyleSheet.create({
    // ⚠️ ALWAYS `display: 'none'` — see `FieldsPane.tsx`'s own docblock on
    // `app.css:18202`'s `.is-tabbed …  .tasks-team-heading` rule, which this
    // page's permanently-tabbed state (checklist item 21) makes unconditional.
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
    // `.tasks-settings-list` (app.css:10402-10410) — a card: a hairline border,
    // a 12px radius, the surface behind it, and `overflow: hidden` so the last
    // row's ruled edge and any row tint stay inside the corners. Nothing in
    // this pane opens a popover, so unlike `SectionsPane`'s own list the clip
    // costs nothing here.
    list: {
      marginTop: 8.8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 12,
      backgroundColor: tokens.surface,
      overflow: 'hidden',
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
    // `.tasks-settings-row:last-child { border-bottom: 0 }` (app.css:10424).
    rowLast: {
      borderBottomWidth: 0,
    },
    // `.tasks-settings-name` (app.css:10427-10432).
    name: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      fontFamily: tokens['font-sans'],
      fontSize: 14.4,
      fontWeight: 600,
      color: tokens.ink,
    },
    // `.tasks-settings-row.is-fixed .tasks-settings-name` (app.css:9507).
    nameFixed: {
      color: tokens.faint,
    },
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.faint,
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
      // `border: 1px solid transparent` at rest (`app.css:4849`) — reserved
      // so `iconButtonHovered`'s own border below does not shift the box.
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    iconButtonOn: {
      backgroundColor: tokens['surface-2'],
    },
    // `.tasks-icon-button:hover` (`app.css:4855`) — background and border;
    // ordered before `iconButtonOn` so the "on" background (already the same
    // `--surface-2`) and `.is-on`'s own colour (`:11054`) still win on top of
    // it at equal specificity, the same "later rule wins" reasoning this
    // batch has used throughout.
    iconButtonHovered: {
      backgroundColor: tokens['surface-2'],
      borderColor: tokens.line,
    },
    iconGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
    },
    iconGlyphHovered: {
      color: tokens['ink-soft'],
    },
    // `.tasks-icon-button.is-on` (app.css:10488).
    iconGlyphOn: {
      color: tokens.forest,
    },
  });

  return (
    <View testID={props.testID}>
      {/* Phone: the bar names the page, with its icon — no lone icon over the copy. */}
      {phone ? null : (
        <Text role="heading" aria-level={2} style={styles.heading}>
          {props.icon('fa-table-cells-large')}
          {props.text.heading}
        </Text>
      )}
      <Text style={styles.hint}>{props.text.hint}</Text>

      <View id="tasks-tabs-list" style={styles.list}>
        {props.rows.map((row, index) => (
          <View
            key={row.key}
            style={[styles.row, index === props.rows.length - 1 && styles.rowLast]}
            dataSet={{ tabKey: row.key }}
          >
            <Text style={[styles.name, row.fixed && styles.nameFixed]}>
              <Text style={styles.glyph} aria-hidden>
                {props.icon(row.icon)}
              </Text>
              {/* The phone's gap between icon and label: nested text takes no margin or `gap` natively. */}
              {phone ? '\u2002' : null}
              {row.label}
            </Text>

            {row.fixed ? (
              <Chip label={props.text.alwaysShown} testID={props.testID === undefined ? undefined : `${props.testID}-fixed-${row.key}`} />
            ) : phone ? (
              <Switch
                value={row.on}
                onValueChange={() => props.onToggle(row.key)}
                accessibilityLabel={row.label}
                testID={props.testID === undefined ? undefined : `${props.testID}-toggle-${row.key}`}
                {...switchColours(tokens, undefined)}
              />
            ) : (
              <Pressable
                role="button"
                accessibilityLabel={props.text.toggle}
                title={props.text.toggle}
                aria-pressed={row.on}
                style={[
                  styles.iconButton,
                  hoveredToggle === row.key && styles.iconButtonHovered,
                  row.on && styles.iconButtonOn,
                ]}
                onPress={() => props.onToggle(row.key)}
                onHoverIn={() => setHoveredToggle(row.key)}
                onHoverOut={() => setHoveredToggle((current) => (current === row.key ? null : current))}
                testID={props.testID === undefined ? undefined : `${props.testID}-toggle-${row.key}`}
              >
                <Text
                  style={[
                    styles.iconGlyph,
                    hoveredToggle === row.key && styles.iconGlyphHovered,
                    row.on && styles.iconGlyphOn,
                  ]}
                >
                  {props.icon(row.on ? 'fa-eye' : 'fa-eye-slash')}
                </Text>
              </Pressable>
            )}
          </View>
        ))}
      </View>

      <Text style={styles.hint}>{props.text.offHint}</Text>
    </View>
  );
}
