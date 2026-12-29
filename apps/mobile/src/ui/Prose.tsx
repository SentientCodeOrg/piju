/**
 * The product's Markdown, drawn.
 *
 * ⚠️ A `<Text>` TREE, NOT A WEB VIEW. `src/prose/parse.ts` decides what a
 * description, a comment or a note MEANS — it is the reader of what
 * `App\Services\TaskMarkdown` writes, with no React in it so the suite stays
 * headless — and this decides what that looks like, in the app's own type scale
 * and palette. A heading in a description is the heading the sheet already
 * draws; a link is the accent every other control uses; a code span is the
 * mono face the composer's chips use. Nothing here is a second design.
 *
 * ⚠️ A BOX TICKS ONLY WHEN `onToggleTask` IS GIVEN. On the web a tick flips one
 * character of the stored Markdown (`TaskChecklist`), re-renders, and checks
 * its own work; `@piju/core/prose`'s `toggleTaskItem` is that same flip, ported
 * for a caller that has no server round trip to lean on — it checks its own
 * work against `taskStates()` the same way. A caller with no `onToggleTask` gets
 * what this file has always drawn: a box that says what the desk said, and a
 * tap on the description opens the source, where the `x` can be typed.
 *
 * ⚠️ LINKS OPEN OUTSIDE. `http(s)` in the system's browser sheet, mail and
 * phone numbers in the apps that own them, and a path on the product's own
 * host against the server this phone is paired to — never a web view, for the
 * reason the profile page gives: this app holds a bearer token so that it does
 * not hold a session cookie. Anything else `safeHref` has already refused, and
 * the words were drawn without a link.
 *
 * ⚠️ `@handle` IS TINTED AND NOT LINKED, as the thread has always drawn it:
 * tapping a name would want a person screen this app does not have, and the
 * colour is what a reader scanning for their own handle needs.
 */

import React, { useMemo } from 'react';
import {
  Pressable, StyleSheet, Text, View,
  type GestureResponderEvent, type StyleProp, type TextStyle,
} from 'react-native';

import { Glyph } from './icons';
import { colour, font, radius, space, text, textFactor, themed } from './theme';
import { useApp, useView } from './state';
import { resolveMentions } from './mentions';
import { openHref } from './openHref';
import { parse, type Block, type Inline } from '@piju/core/prose';

type Open = (href: string) => void;

export function Prose({ source, style, selectable = false, onToggleTask }: {
  source: string | null | undefined;
  /** Laid over every run of body text — a colour, mostly. */
  style?: StyleProp<TextStyle>;
  selectable?: boolean;
  /**
   * Given, a checklist box becomes pressable and calls this with its
   * document-order index — the same numbering `@piju/core/prose`'s
   * `toggleTaskItem` and `taskStates` count by. Omitted, boxes draw exactly
   * as they always have.
   */
  onToggleTask?: (index: number) => void;
}): React.ReactElement | null {
  const app = useApp();
  const people = useView((held) => held.db.all<{ id: number; name: string }>('select distinct id, name from people'));
  const tree = useMemo(() => {
    const names = new Map((people ?? []).map((person) => [Number(person.id), person.name]));
    return resolveMentions(parse(source), names);
  }, [source, people]);

  if (tree.length === 0) {
    return null;
  }

  const open: Open = (href) => openHref(href, app.serverUrl, app.db);

  return (
    <View style={styles.prose}>
      {tree.map((block, at) => (
        <Blocks
          key={at}
          block={block}
          base={style}
          selectable={selectable}
          open={open}
          onToggleTask={onToggleTask}
        />
      ))}
    </View>
  );
}

/** Inline nodes as nested `<Text>`; plain strings ride along as they are. */
function runs(nodes: Inline[], open: Open, prefix: string): React.ReactNode[] {
  return nodes.map((node, at) => {
    const key = `${prefix}.${at}`;

    switch (node.kind) {
      case 'text':
        return node.text;
      case 'break':
        return '\n';
      case 'code':
        return <Text key={key} style={styles.codeSpan}>{node.text}</Text>;
      case 'mention':
        return <Text key={key} style={styles.mention}>{node.text}</Text>;
      case 'link':
        return (
          <Text key={key} style={styles.link} onPress={() => open(node.href)}>
            {runs(node.children, open, key)}
          </Text>
        );
      case 'strong':
        return <Text key={key} style={styles.strong}>{runs(node.children, open, key)}</Text>;
      case 'em':
        return <Text key={key} style={styles.em}>{runs(node.children, open, key)}</Text>;
      case 'del':
        return <Text key={key} style={styles.del}>{runs(node.children, open, key)}</Text>;
      case 'mark':
        return <Text key={key} style={styles.mark}>{runs(node.children, open, key)}</Text>;
      case 'u':
        return <Text key={key} style={styles.u}>{runs(node.children, open, key)}</Text>;
      // Only a `raw` parse makes these, which this never asks for; words, not nothing, if one arrives.
      case 'image':
        return runs(node.alt, open, key);
      case 'wiki':
        return `[[${node.title}]]`;
      default:
        return null;
    }
  });
}

function Blocks({ block, base, selectable, open, onToggleTask }: {
  block: Block;
  base: StyleProp<TextStyle>;
  selectable: boolean;
  open: Open;
  onToggleTask?: (index: number) => void;
}): React.ReactElement | null {
  switch (block.kind) {
    case 'paragraph':
      return (
        <Text selectable={selectable} style={[text.body, base]}>
          {runs(block.children, open, 'p')}
        </Text>
      );

    case 'heading':
      // ⚠️ TWO SIZES, NOT SIX. The sheet's own scale has a heading and a body;
      // a description with `####` in it gets a bold body line, which is what
      // the web's drawer draws for it too once the scale runs out.
      return (
        <Text
          selectable={selectable}
          style={[
            block.level <= 2 ? text.heading : text.body,
            block.level > 2 ? styles.strong : null,
            styles.heading,
            base,
          ]}
        >
          {runs(block.children, open, 'h')}
        </Text>
      );

    case 'list':
      return (
        <View style={[styles.list, block.loose ? styles.loose : null]}>
          {block.items.map((item, at) => (
            <View key={at} style={styles.item}>
              <View style={styles.marker}>
                {item.checked !== null ? (
                  <TaskBox
                    checked={item.checked}
                    // ⚠️ THE PARSER'S STAMP, NOT A RENDER-TIME COUNTER, which
                    // numbered a nested box after its parent's later siblings.
                    index={item.task ?? 0}
                    onToggleTask={onToggleTask}
                  />
                ) : (
                  <Text style={[text.body, styles.markerText]}>
                    {block.ordered ? `${block.start + at}.` : '•'}
                  </Text>
                )}
              </View>
              <View style={[styles.itemBody, block.loose ? styles.loose : null]}>
                {item.children.map((child, i) => (
                  <Blocks
                    key={i}
                    block={child}
                    base={base}
                    selectable={selectable}
                    open={open}
                              onToggleTask={onToggleTask}
                  />
                ))}
              </View>
            </View>
          ))}
        </View>
      );

    case 'quote':
      return (
        <View style={styles.quote}>
          {block.children.map((child, i) => (
            <Blocks
              key={i}
              block={child}
              base={base}
              selectable={selectable}
              open={open}
                  onToggleTask={onToggleTask}
            />
          ))}
        </View>
      );

    case 'code':
      return (
        <View style={styles.codeBlock}>
          <Text selectable={selectable} style={styles.codeText}>{block.text}</Text>
        </View>
      );

    case 'rule':
      return <View style={styles.rule} />;

    case 'table':
      return (
        <View style={styles.table}>
          <View style={[styles.row, styles.rowHead]}>
            {block.head.map((cell, at) => (
              <Text key={at} selectable={selectable} style={[text.chip, styles.cell, styles.strong]}>
                {runs(cell, open, `th${at}`)}
              </Text>
            ))}
          </View>
          {block.rows.map((row, r) => (
            <View key={r} style={styles.row}>
              {row.map((cell, at) => (
                <Text key={at} selectable={selectable} style={[text.card, styles.cell, base]}>
                  {runs(cell, open, `td${r}.${at}`)}
                </Text>
              ))}
            </View>
          ))}
        </View>
      );

    default:
      return null;
  }
}

/**
 * A checklist box. Without `onToggleTask` it draws exactly what this file
 * always has — a plain `View`. Given one, it is a nested `Pressable`: nested,
 * because `DrawerSheet` wraps the whole `<Prose>` in a `Pressable` that opens
 * the source editor, and `event.stopPropagation()` is what keeps a tick from
 * also opening it.
 */
function TaskBox({ checked, index, onToggleTask }: {
  checked: boolean;
  index: number;
  onToggleTask?: (index: number) => void;
}): React.ReactElement {
  const tick = checked ? <Glyph name="tick" size={11} color={colour.onAccent} weight="bold" /> : null;

  if (!onToggleTask) {
    return <View style={[styles.box, checked ? styles.boxOn : null]}>{tick}</View>;
  }

  const press = (event: GestureResponderEvent): void => {
    event.stopPropagation();
    onToggleTask(index);
  };

  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      hitSlop={8}
      onPress={press}
      style={[styles.box, checked ? styles.boxOn : null]}
    >
      {tick}
    </Pressable>
  );
}

const styles = themed(() => ({
  prose: { gap: space.sm },
  strong: { fontWeight: '600' as const },
  em: { fontStyle: 'italic' as const },
  del: { textDecorationLine: 'line-through' as const },
  u: { textDecorationLine: 'underline' as const },
  mark: { backgroundColor: colour.goldTint, color: colour.goldInk },
  codeSpan: { fontFamily: font.mono, fontSize: 13 * textFactor(), backgroundColor: colour.surface2, color: colour.ink },
  link: { color: colour.accentDeep, textDecorationLine: 'underline' as const },
  mention: { color: colour.accentDeep },
  heading: { marginTop: space.xs },
  list: { gap: space.xs },
  // A loose list is spaced as paragraphs are, as the server's `<p>` items are.
  loose: { gap: space.sm },
  item: { flexDirection: 'row' as const, gap: space.sm },
  // ⚠️ A FIXED COLUMN, SO A LIST'S TEXT LINES UP whether the marker is `•`,
  // `10.` or a box — and so a nested list steps in by the same amount.
  marker: { width: 22, alignItems: 'flex-end' as const },
  markerText: { color: colour.muted },
  itemBody: { flex: 1, gap: space.xs },
  box: {
    width: 16,
    height: 16,
    marginTop: 3,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colour.lineStrong,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  boxOn: { backgroundColor: colour.accent, borderColor: colour.accent },
  quote: { borderLeftWidth: 3, borderLeftColor: colour.lineStrong, paddingLeft: space.md, gap: space.sm },
  codeBlock: { backgroundColor: colour.surface2, borderRadius: radius.md, padding: space.md },
  codeText: { fontFamily: font.mono, fontSize: 13 * textFactor(), lineHeight: 18 * textFactor(), color: colour.ink },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: colour.lineStrong, marginVertical: space.xs },
  table: { borderWidth: StyleSheet.hairlineWidth, borderColor: colour.line, borderRadius: radius.md, overflow: 'hidden' as const },
  row: { flexDirection: 'row' as const, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colour.line },
  rowHead: { borderTopWidth: 0, backgroundColor: colour.surface2 },
  cell: { flex: 1, paddingHorizontal: space.sm, paddingVertical: space.xs },
}));
