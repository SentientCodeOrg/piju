/**
 * One attachment, as the front page's files card draws it — the Tier A twin
 * of `home-card-files.blade.php`'s row (`:64-114`).
 *
 * ⚠️ `data-file-row`, BARE, NEW — B3 of the adversarial review (rev3):
 * `web/menu/row.ts`'s `FILE_TARGETS` (`:263`) is `'.tasks-home-event-row[data-
 * file-id]'`, a CLASS this row cannot carry, and no batch's file list named
 * the fix until that review caught it. Without this attribute the ⋯ opens
 * nothing at all — batch 8i widens `FILE_TARGETS` to
 * `', [data-file-row][data-file-id]'`, class kept as the fallback, and this
 * row is what it is meant to find.
 *
 * ⚠️ THE CLICK LOOKS AT THE FILE WHERE THERE IS SOMETHING TO SEE, and falls
 * back to the task otherwise — `href` already carries the server's answer
 * (`HomeScreen::filesCard()`), never re-derived here from `previewKind`.
 *
 * ⚠️ `data-file-kind` IS OMITTED, NOT EMPTY, WHEN THERE IS NONE — Blade's own
 * `@if ($fileKind !== null)`, matched here with a spread rather than a bare
 * `undefined` value (`@piju/ui`'s `dataSet` takes `Record<string, string |
 * number>`, so a key present with an `undefined` value is not the same
 * absence a reader of the DOM would find).
 *
 * ⚠️ TIER A. Moved from `resources/js/ui/app/home/HomeFileRow.tsx` (batch 1
 * of the web-components-on-the-phone plan), unchanged apart from its own
 * imports — `resources/js/ui/app/home/HomeFileRow.tsx` now re-exports this.
 * A device with no authenticated bytes route always sends `previewKind:
 * null`, which this row already renders correctly (no `data-file-kind`, and
 * `href` falls back to the task) — nothing here changed for that case.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '../../../index';

import { useTokens } from '../../../tokens';

export interface HomeFileRowShape {
  id: number;
  /**
   * This row's own identity, unique across everything the list draws — the
   * React key, the testIDs, and what {@link HomeFileRowProps.onOpen} hands
   * back so the container knows WHICH row was pressed.
   *
   * ⚠️ OPTIONAL, AND ABSENT MEANS THE WEB. One web page's rows are one
   * tenant's, where `id` is already unique and was the key all along. A client
   * that aggregates workspaces fills this instead: `homeFiles()` spans every
   * membership this device holds, so two attachments — in two workspaces — can
   * carry the same number, and the phone sends `${tenantId}:${id}`.
   */
  rowKey?: string;
  name: string;
  sizeBytes: number;
  previewKind: string | null;
  openHref: string;
  taskHref: string | null;
  href: string;
  taskTitle: string | null;
  by: string | null;
  when: string | null;
  /**
   * The workspace this file's task sits in, drawn as its own meta part.
   *
   * ⚠️ `TaskRowDisplay.workspace`'s OWN RULE, not a new one: filled only where
   * the account has several, absent everywhere else — a single-workspace
   * reader is told nothing they do not already know. The web sends none.
   */
  workspace?: string | null;
}

export interface HomeFileRowProps {
  row: HomeFileRowShape;
  menuLabel: string | null;
  icon: (glyph: string) => React.ReactNode;
  /** The workspace draws as this glyph + its name, spoken as "{label}: {name}", `TaskRowContent`'s own prop. */
  workspaceMark?: { glyph: React.ReactNode; label: string };
  /** The pressed file's id AND its {@link HomeFileRowShape.rowKey} — the second is the only one of the two that tells two same-numbered rows apart. */
  onOpen: (id: number, rowKey: string) => void;
  onRowMenu: (id: number) => void;
  testID?: string;
}

export function HomeFileRow(props: HomeFileRowProps): React.ReactElement {
  const tokens = useTokens();
  const { row } = props;
  const rowKey = row.rowKey ?? String(row.id);
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}-${rowKey}`);

  // See `HomeEventRow.tsx`'s own note on this same pair — identical markup
  // (`.tasks-home-event-row` > `.tasks-home-event` + `.tasks-rowmenu`),
  // `home-card-files.blade.php:64-114`.
  const [rowHovered, setRowHovered] = useState(false);
  const [menuHovered, setMenuHovered] = useState(false);

  const styles = StyleSheet.create({
    root: {
      position: 'relative',
    },
    link: {
      paddingVertical: 8,
      paddingHorizontal: 7.2,
      borderRadius: 10,
    },
    linkHovered: {
      backgroundColor: tokens['surface-2'],
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.6,
      lineHeight: 18.36,
      fontWeight: 600,
      color: tokens.ink,
      paddingRight: 28.8,
    },
    meta: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 5.6,
      marginTop: 2.4,
    },
    metaText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.68,
      lineHeight: 16.352,
      color: tokens.faint,
    },
    workspace: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    dot: {
      width: 3,
      height: 3,
      borderRadius: 999,
      backgroundColor: tokens['line-strong'],
    },
    menu: {
      position: 'absolute',
      top: 5.6,
      right: 5.6,
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 7,
      opacity: 0.45,
    },
    menuRevealed: {
      opacity: 1,
    },
    // `.tasks-rowmenu:hover` (app.css:12681) — see `HomeEventRow.tsx`'s own
    // note on this identical pair: `opacity` restated even though this
    // row's own nesting already guarantees it whenever `menuHoveredSelf`
    // applies.
    menuHoveredSelf: {
      opacity: 1,
      backgroundColor: tokens['surface-2'],
    },
    menuGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      color: tokens.faint,
    },
    menuGlyphOn: {
      color: tokens.ink,
    },
  });

  const metaParts = [row.taskTitle, row.workspace ? <View style={styles.workspace} testID={part('workspace')}>{props.workspaceMark ? props.workspaceMark.glyph : props.icon('fas fa-building')}<Text style={styles.metaText} accessibilityLabel={props.workspaceMark ? `${props.workspaceMark.label}: ${row.workspace}` : undefined}>{row.workspace}</Text></View> : null, row.by, row.when].filter((part) => part !== null && part !== '');

  return (
    <View
      style={styles.root}
      onPointerEnter={() => setRowHovered(true)}
      onPointerLeave={() => setRowHovered(false)}
      dataSet={{
        fileRow: '',
        fileId: String(row.id),
        fileOpen: row.openHref,
        ...(row.taskHref !== null ? { fileTask: row.taskHref } : {}),
        ...(row.previewKind !== null ? { fileKind: row.previewKind } : {}),
        fileName: row.name,
        fileSize: row.sizeBytes,
      }}
      testID={part('row')}
    >
      <Pressable
        style={rowHovered ? [styles.link, styles.linkHovered] : styles.link}
        href={row.href}
        dataSet={{
          menuThrough: '',
          ...(row.previewKind !== null ? { filePreview: '' } : {}),
        }}
        onPress={() => props.onOpen(row.id, rowKey)}
        testID={part('title')}
      >
        <Text style={styles.title} numberOfLines={1}>
          {row.name}
        </Text>

        <View style={styles.meta}>
          {metaParts.map((text, index) => (
            <React.Fragment key={index}>
              {index > 0 && <View style={styles.dot} />}
              {typeof text === 'string' ? <Text style={styles.metaText}>{text}</Text> : text}
            </React.Fragment>
          ))}
        </View>
      </Pressable>

      {props.menuLabel !== null && (
        <Pressable
          style={({ focused }) => [
            styles.menu,
            (rowHovered || focused) && styles.menuRevealed,
            menuHovered && styles.menuHoveredSelf,
          ]}
          dataSet={{ rowMenu: '' }}
          accessibilityLabel={props.menuLabel}
          title={props.menuLabel}
          aria-haspopup="true"
          onPress={() => props.onRowMenu(row.id)}
          onHoverIn={() => setMenuHovered(true)}
          onHoverOut={() => setMenuHovered(false)}
          testID={part('menu')}
        >
          <Text style={menuHovered ? [styles.menuGlyph, styles.menuGlyphOn] : styles.menuGlyph}>{props.icon('fas fa-ellipsis')}</Text>
        </Pressable>
      )}
    </View>
  );
}
