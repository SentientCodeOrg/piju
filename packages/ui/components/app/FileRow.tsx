/**
 * One file, grid or row — `.tasks-file` in `files.blade.php`, drawn either
 * under `.tasks-files.is-grid` or `.tasks-files.is-list`. ONE component for
 * both, exactly as the Blade page kept one markup under two classes rather
 * than two blocks: two components is how a row comes to show an uploader
 * the tile forgot, the same reasoning `FileGrid.tsx`'s own docblock states
 * for the list that wraps this.
 *
 * ⚠️ TIER A. Every sentence, href and boolean already arrived finished on
 * `FilesRow`; this file only decides which callback a press fires
 * (`onOpen` for the tile, `onNavigate` for the task link and the save
 * anchor) and how to lay the same facts out under two different geometries.
 *
 * ⚠️ THE OPENER IS A `Pressable role="button"` WHEN `preview !== null` AND A
 * `role="link"` WHEN IT IS NULL — exactly the `<button>`/`<a>` choice Blade
 * made, for the same reason (`FilesRow.preview`'s own docblock: a file that
 * cannot be shown is offered as the download it has always been, never a
 * lightbox that would 404). `openLabelFor()` (from `FilesView.tsx`, see its
 * own docblock — the fixer round that trimmed `openLabel`/`saveLabel` off the
 * wire) composes the accessible name either way, and — per the contract's own
 * note — THE VIEW NEVER DECIDES WHICH THING A PRESS DOES: both roles call the
 * same `onOpen(file)`, and it is the container's `onOpen` that branches on
 * `preview` to open the lightbox or assign `downloadHref`. This file only
 * draws the two different announcements.
 *
 * ⚠️ THE THUMBNAIL IS A SLOT, NOT AN `<img>` — `FilesView.tsx`'s own
 * docblock explains why `thumb` is a per-row render prop rather than a fixed
 * node. `thumb` is only ever asked for a row whose own `file.thumb` is true
 * AND whose `preview` is not null (a file with no preview never shows a
 * picture, only a glyph, exactly as Blade's `@if ($file['thumbnail'])` sits
 * inside the `@if ($file['preview_kind'])` branch and never the `@else`).
 *
 * ⚠️ `.tasks-file-facts > * + *::before` DRAWS THE DOT AS A PSEUDO-ELEMENT,
 * WHICH HAS NO TIER A FORM (`packages/ui/style.ts`'s own `REFUSED` map:
 * `content` is refused outright — "render the thing"). So the dot is a real
 * `<Text>` between the facts here, which is a recorded regression from
 * Blade's own reasoning for choosing CSS in the first place (its comment:
 * "so the markup carries no separator that would be read out as a
 * character by a screen reader") — `@piju/ui`'s `View`/`Text` expose no
 * `aria-hidden` route either (see `Avatar.tsx`'s own docblock for the same
 * gap), so this dot has no way to hide itself from a screen reader the way
 * Blade's CSS-drawn one did.
 *
 * ⚠️ THE 640px RULE (app.css:15491) IS A VIEWPORT MEDIA QUERY, NOT A
 * CONTAINER QUERY — `useBreakpoint()`'s own thresholds are 0 / 768 / 1200
 * (`packages/ui/platform.ts`), so there is no step at 640 to ask for
 * exactly, and the brief is explicit that this file may not read `window`
 * itself. `'compact'` (< 768) is the nearest available proxy: the uploader
 * (and its following separator) drops in the ROWS layout under `compact`
 * rather than under exactly 640px, which fires 128px earlier than Blade's
 * own rule did. Recorded here rather than silently treated as exact.
 *
 * ⚠️ `compact` ARRIVES AS A PROP, NOT A HOOK CALL — fixed in the same round
 * that trimmed `openLabel`/`saveLabel`. This file used to call
 * `useBreakpoint()` itself, which is a `resize` listener and a `useState`
 * PER ROW (`packages/ui/platform.ts`): fine for `ActivityRow`/`TrashRow`,
 * whose lists are bounded, and 2,000 listeners and 2,000 state writes per
 * resize tick at `SpaceFileLister::CEILING`, which this list is not bounded
 * by. `FileGrid` reads the breakpoint once and hands every row the same
 * boolean.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View, type Style } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { openLabelFor, saveLabelFor, type FilesLabels, type FilesRow } from './FilesView';

export interface FileRowProps {
  file: FilesRow;
  layout: 'grid' | 'list';
  /** Grid only: the exact tile width once `FileGrid` has measured, or its pre-measurement approximation. Ignored in the rows layout. */
  tileStyle?: Style;
  /** True for the list's last row — no bottom border in the rows layout, `.tasks-file:last-child`. */
  last: boolean;
  /**
   * `useBreakpoint() === 'compact'`, read ONCE by `FileGrid` and passed down —
   * see this file's own docblock on why a `useBreakpoint()` call per row is a
   * regression this list cannot afford.
   */
  compact: boolean;
  labels: FilesLabels;
  icon: (glyph: string) => React.ReactNode;
  /** The thumbnail slot — see `FilesView.tsx`'s own docblock. */
  thumb?: (file: FilesRow) => React.ReactNode;
  onOpen: (file: FilesRow) => void;
  onNavigate: (href: string) => void;
}

export function FileRow(props: FileRowProps): React.ReactElement {
  const tokens = useTokens();
  const { file } = props;
  const grid = props.layout === 'grid';

  const canPreview = file.preview !== null;
  const showThumb = canPreview && file.thumb && props.thumb !== undefined;

  // The uploader (and its leading dot) drops in the ROWS layout only, under
  // the (approximated) phone width — see this file's own docblock.
  const hideUploader = !grid && props.compact;
  // ⚠️ FOR THE HOVER STYLE FUNCTION CANNOT REACH: each control's own glyph/
  // text colour — see `NoteGroup.tsx`'s own `renameHovered`/`deleteHovered`
  // for the same fix. One row per component instance, so a plain boolean is
  // enough for each.
  const [openHovered, setOpenHovered] = useState(false);
  const [taskHovered, setTaskHovered] = useState(false);
  const [saveHovered, setSaveHovered] = useState(false);

  const styles = StyleSheet.create({
    root: {
      position: 'relative',
      minWidth: 0,
      backgroundColor: tokens.surface,
      overflow: 'hidden',
      ...(grid
        ? {
            flexDirection: 'column',
            borderWidth: 1,
            borderStyle: 'solid',
            borderColor: tokens.line,
            borderRadius: 12,
          }
        : {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 11.2,
            paddingTop: 6.4,
            paddingBottom: 6.4,
            paddingLeft: 9.6,
            paddingRight: 9.6,
            borderBottomWidth: props.last ? 0 : 1,
            borderBottomColor: tokens.line,
            borderStyle: 'solid',
            borderRadius: 0,
          }),
    },
    open: grid
      ? {
          width: '100%',
          height: 128,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: tokens['surface-2'],
          borderBottomWidth: 1,
          borderBottomColor: tokens.line,
          borderStyle: 'solid',
        }
      : {
          width: 38,
          height: 38,
          flexGrow: 0,
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: tokens['surface-2'],
          borderWidth: 1,
          borderColor: tokens.line,
          borderStyle: 'solid',
          borderRadius: 8,
          overflow: 'hidden',
        },
    // ⚠️ `.tasks-file-glyph` (app.css:15321, 1.9rem = 30.4px grid; app.css:15434,
    // 1rem = 16px rows) IS PORTED AS THESE TWO NUMBERS, NOT AS THE CLASS
    // NAME — `@piju/ui`'s `View`/`Text` take no `className` (only `style`,
    // `dataSet` for a vanilla module's own hook, and `testID`), so there is
    // no route to carry a raw CSS class onto a Tier A element. The geometry
    // is reproduced exactly; the class itself is now dead in `app.css` —
    // recorded here rather than left to be found only by grepping the
    // stylesheet for a selector nothing renders under any more.
    // ⚠️ `lineHeight` EQUAL TO `fontSize` — icon-only, no sibling text in
    // this square to match a row's own rhythm against, the same convention
    // 42 other glyph texts in this commit already carry.
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: grid ? 30.4 : 16,
      lineHeight: grid ? 30.4 : 16,
      color: tokens.faint,
    },
    // `.tasks-file-open:hover { color: var(--ink-soft); }` (`app.css:15875`).
    glyphHovered: {
      fontFamily: tokens['font-sans'],
      fontSize: grid ? 30.4 : 16,
      lineHeight: grid ? 30.4 : 16,
      color: tokens['ink-soft'],
    },
    // ⚠️ `.tasks-file-body` (app.css:15323, :15436) IS PORTED THE SAME WAY —
    // see `glyph`, immediately above: the padding and gap below are its
    // numbers, and the class name has nothing left to apply to either.
    body: grid
      ? {
          flexDirection: 'column',
          gap: 2.4,
          minWidth: 0,
          paddingTop: 8.8,
          paddingBottom: 2.4,
          paddingLeft: 9.6,
          paddingRight: 9.6,
        }
      : {
          flexDirection: 'column',
          gap: 2.4,
          minWidth: 0,
          flexGrow: 1,
          flexShrink: 1,
        },
    name: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      // 13.12px at the body's 1.5 line-height, per the brief's own worked
      // example.
      lineHeight: 19.7,
      fontWeight: 600,
      color: tokens.ink,
    },
    taskRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
      minWidth: 0,
    },
    // ⚠️ `lineHeight` EQUAL TO `fontSize` — see `glyph`'s own note above.
    taskGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 11.84,
      color: tokens.muted,
    },
    taskText: {
      flex: 1,
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.8,
      color: tokens.muted,
    },
    taskDone: {
      textDecorationLine: 'line-through',
    },
    // `.tasks-file-task:hover { color: var(--ink); text-decoration: none; }`
    // (`app.css:15921`) — no underline is drawn here at rest to remove.
    taskGlyphHovered: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 11.84,
      color: tokens.ink,
    },
    taskTextHovered: {
      color: tokens.ink,
    },
    facts: grid
      ? {
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 4.8,
          paddingTop: 1.6,
          paddingBottom: 8.8,
          paddingLeft: 9.6,
          paddingRight: 9.6,
        }
      : {
          flexDirection: 'row',
          flexWrap: 'nowrap',
          alignItems: 'center',
          gap: 4.8,
          flexGrow: 0,
          flexShrink: 0,
        },
    factText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.36,
      lineHeight: 17,
      color: tokens.faint,
    },
    who: {
      flexShrink: 1,
      minWidth: 0,
    },
    save: grid
      ? {
          position: 'absolute',
          top: 7.2,
          right: 7.2,
          width: 26,
          height: 26,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 8,
          backgroundColor: tokens.surface,
        }
      : {
          width: 26,
          height: 26,
          flexGrow: 0,
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 8,
          backgroundColor: 'transparent',
        },
    // ⚠️ `lineHeight` EQUAL TO `fontSize` — see `glyph`'s own note above.
    saveGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 11.84,
      color: tokens.muted,
    },
    // `.tasks-file-save:hover { color: var(--ink); text-decoration: none; }`
    // (`app.css:15963`).
    saveGlyphHovered: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 11.84,
      color: tokens.ink,
    },
  });

  const facts: Array<{ key: string; node: React.ReactNode }> = [];

  if (!hideUploader) {
    facts.push({
      key: 'who',
      node: (
        <Text style={[styles.factText, styles.who]} numberOfLines={1}>
          {file.uploader}
        </Text>
      ),
    });
  }

  facts.push({
    key: 'when',
    node: (
      <Text style={styles.factText} title={file.whenFull}>
        {file.when}
      </Text>
    ),
  });

  facts.push({
    key: 'size',
    node: <Text style={styles.factText}>{file.size}</Text>,
  });

  return (
    <View style={[styles.root, props.tileStyle]} testID={`files-file-${file.id}`}>
      <Pressable
        role={canPreview ? 'button' : 'link'}
        onPress={() => props.onOpen(file)}
        accessibilityLabel={openLabelFor(file, props.labels)}
        onHoverIn={() => setOpenHovered(true)}
        onHoverOut={() => setOpenHovered(false)}
        style={styles.open}
        testID={`files-file-open-${file.id}`}
      >
        {showThumb ? props.thumb!(file) : <Text style={openHovered ? styles.glyphHovered : styles.glyph}>{props.icon(file.glyph)}</Text>}
      </Pressable>

      <View style={styles.body}>
        <Text style={styles.name} numberOfLines={1} title={file.name} testID={`files-file-name-${file.id}`}>
          {file.name}
        </Text>

        <Pressable
          role="link"
          onPress={() => props.onNavigate(file.taskHref)}
          title={file.taskLabel}
          onHoverIn={() => setTaskHovered(true)}
          onHoverOut={() => setTaskHovered(false)}
          style={styles.taskRow}
          testID={`files-file-task-${file.id}`}
        >
          <Text style={taskHovered ? styles.taskGlyphHovered : styles.taskGlyph}>
            {props.icon(file.taskDone ? 'fas fa-circle-check' : 'fas fa-circle-dot')}
          </Text>
          <Text
            style={[styles.taskText, file.taskDone && styles.taskDone, taskHovered && styles.taskTextHovered]}
            numberOfLines={1}
          >
            {file.taskTitle}
          </Text>
        </Pressable>
      </View>

      <View style={styles.facts} testID={`files-file-facts-${file.id}`}>
        {facts.map((fact, index) => (
          <React.Fragment key={fact.key}>
            {index > 0 && <Text style={styles.factText}>·</Text>}
            {fact.node}
          </React.Fragment>
        ))}
      </View>

      <Pressable
        role="link"
        onPress={() => props.onNavigate(file.downloadHref)}
        accessibilityLabel={saveLabelFor(file, props.labels)}
        title={props.labels.download}
        onHoverIn={() => setSaveHovered(true)}
        onHoverOut={() => setSaveHovered(false)}
        style={styles.save}
        testID={`files-file-save-${file.id}`}
      >
        <Text style={saveHovered ? styles.saveGlyphHovered : styles.saveGlyph}>{props.icon('fas fa-download')}</Text>
      </Pressable>
    </View>
  );
}
