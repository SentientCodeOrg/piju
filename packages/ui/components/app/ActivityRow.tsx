/**
 * One bundle of the record — `.tasks-activity-row` in
 * `partials/activity-rows.blade.php`: an icon rail, one person's sentence
 * about one subject, the clock, and — when the run had more than one event —
 * a disclosure over the rest of it. `ActivityView` draws one of these per
 * bundle, in order, interleaved with `DayHeading`s and at most one divider.
 *
 * ⚠️ TIER A. Every sentence, name and href already arrived finished; this
 * file only decides which callback a link fires, by the link's own role on
 * the row — the actor and the board chip are `onVisit` (a React destination,
 * `/activity?…` under another question), the subject is `onOpen` (a Blade
 * destination, `/t/{id}` or the board's own path).
 *
 * ⚠️ THE ICON IS COLOURED BY THE EVENT, NOT BY THE TASK'S CURRENT STATE —
 * `bundle.type` (the head line's own `event_type`), never `bundle.subject`.
 * `resources/css/app-activity.css`'s own comment: tinting every row of a
 * finished task green made a comment written in June wear the colour of a
 * completion. Three families earn a colour (`.tasks-activity-icon--*`):
 * `completed`/`approval` → forest, `deleted` → brick, `created`/
 * `email_inbound` → accent; everything else stays the neutral `surface-2`/
 * `muted` pair. What the task's own current state changes is the SUBJECT's
 * look (`subject.done`, below), a fact about the thing rather than the
 * moment this row records.
 *
 * ⚠️ THE ACTOR-PLUS-SENTENCE LINE IS ONE `Text`, HOLDING A NESTED PRESSABLE
 * `Text` FOR THE ACTOR — NOT A ROW OF TWO SIBLING BLOCKS. Blade puts
 * `<a class="tasks-activity-actor">` and `<span class="tasks-activity-said">`
 * inside one `<p>`, letting the browser wrap the sentence around the name as
 * ONE run of prose. A flex-wrap `View` of two `Text` siblings — this file's
 * first shape — is not that: a flex-wrap row breaks BETWEEN its children, not
 * inside the text of either one, so a sentence that does not fit beside the
 * name drops WHOLE onto the next line ("Dev Admin" alone on a line, the rest
 * of the sentence orphaned below it) rather than wrapping mid-sentence the
 * way Blade's `<p>` does. The screenshots caught this at 375px on most rows.
 * The fix is `@piju/ui`'s `Text` gaining `onPress` (`packages/ui/primitives.tsx`)
 * — react-native-web's own `Text` already answers a click on a nested `Text`
 * (`exports/Text/index.js:110`, `hasTextAncestor` renders a `<span>` that
 * inherits the parent's font) — so the actor is now a CHILD `Text` inside the
 * line's own `Text`, not a `Pressable` beside it: `Pressable` still cannot sit
 * inside `Text` (React Native's own nesting rule), but `Text` inside `Text`
 * always could, and now this file uses it. `numberOfLines` stays off both.
 *
 * ⚠️ A SUBJECT WITH NO DESTINATION IS WORDS, NOT A LINK — the branch is on
 * `subject.href`, and `subject.gone` only decides how those words LOOK. A
 * gone subject is the commonest case of it (a task deleted between two
 * queries would otherwise offer a link to a page that no longer exists, on
 * the one screen whose whole job is to be trustworthy about the past), and it
 * is no longer the only one: a workspace row is drawn to an admin who may be
 * acting in a DIFFERENT workspace, where the roster it would link to answers
 * 403 — present, and still not somewhere this reader can be sent. Reading
 * `gone` here instead would send them anyway, on a `href!` that is null. ⚠️ AND A GONE SUBJECT STILL STRIKES THROUGH WHEN
 * IT IS ALSO DONE — Blade's `.is-done .tasks-activity-task` selector matched
 * the gone `<span>` exactly as it matched the linked `<a>`, because `is-done`
 * sits on the row, not on either subject shape. The two conditions
 * (`subject.gone`, `subject.done`) are independent facts about the same
 * subject and this file used to read only one of them per branch — a task
 * both deleted AND finished before it was deleted lost its strike-through the
 * moment it lost its link.
 *
 * ⚠️ "MORE" IS A DISCLOSURE, NOT A FETCH. `bundle.more.lines` already
 * travelled on the wire with the bundle; the toggle only reveals what is
 * already in the DOM/tree, the same shape Blade's `<details>` gave it for
 * free and the same pattern `TwoFactorView.tsx`'s own recovery toggle
 * uses — a plain `Pressable` (`role="button"`, `@piju/ui`'s own default)
 * with `accessibilityState={{ expanded }}`, because `aria-selected` is not
 * announced on a button at all. ⚠️ THE LEADING CARET IS `<summary>`'s OWN
 * MARKER, REDRAWN. A browser's `<details><summary>` draws a disclosure
 * triangle for free; `Pressable` draws nothing, so the toggle read as plain
 * text with no sign it opened anything. `icon('fas fa-caret-right')` /
 * `icon('fas fa-caret-down')` — the row already receives `icon` for its rail
 * glyph — stands in for it, muted and smaller than the label it sits beside.
 *
 * ⚠️ LINE HEIGHTS ARE BLADE'S `line-height: 1.5` (`app-activity.css`'s body
 * rule, inherited, never restated per class), ROUNDED TO PIXELS, NOT LEFT AT
 * react-native-web's OWN ~1.2. Measured against the deleted stylesheet: a
 * 15px line is 22.5px at 1.5, a 13px line is 19.5px, a 12px line is exactly
 * 18px — rounding the half-pixel cases down gives 22/20/18, and every row
 * measured 10–14% shorter without them (95px vs 83px at three rows, the
 * screenshot comparison's own numbers). So `actor`/`said` (15px) carry
 * `lineHeight: 22`; `metaText` (13px, shared by the subject, the gone
 * subject and the board chip) and `moreSummary`/`moreLineText` (13px) carry
 * `lineHeight: 20`; `time` and `moreLineTime` (12px, both literal clock
 * values) carry `lineHeight: 18`.
 *
 * ⚠️ NO `fontVariant: ['tabular-nums']` ON THE TIME, THOUGH `.tasks-activity-
 * time` CARRIES `font-variant-numeric: tabular-nums`. `packages/ui/style.ts`'s
 * `REFUSED`/`REFUSED_VALUES` maps name neither `fontVariant` nor any of its
 * values, but `Style` itself (`export type Style = Record<string, string |
 * number | ShadowOffset | undefined>`) has no array in its value union, so
 * `StyleSheet.create` refuses the assignment at compile time before the
 * runtime denylist is ever consulted — `npx tsc` catches it as
 * `Type 'string[]' is not assignable to type 'string | number | ShadowOffset
 * | undefined'`. So `@piju/ui` does not, in fact, admit this property; the
 * clock column's digits may shift width by a hair as they change, which
 * Blade's rows do not.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, useBreakpoint, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import type { ActivityBundle } from './ActivityView';

export interface ActivityRowProps {
  bundle: ActivityBundle;
  /** True for the list's last row — no bottom border, `.tasks-activity-row:last-child`. */
  last: boolean;
  icon: (glyph: string) => React.ReactNode;
  /** A React destination — the actor, the board chip. */
  onVisit: (href: string) => void;
  /** A Blade destination — the subject. */
  onOpen: (href: string) => void;
}

const FAMILY: Record<string, { bg: 'forest-tint' | 'brick-tint' | 'accent-tint'; fg: 'forest-ink' | 'brick' | 'accent-deep' }> = {
  completed: { bg: 'forest-tint', fg: 'forest-ink' },
  approval: { bg: 'forest-tint', fg: 'forest-ink' },
  deleted: { bg: 'brick-tint', fg: 'brick' },
  created: { bg: 'accent-tint', fg: 'accent-deep' },
  email_inbound: { bg: 'accent-tint', fg: 'accent-deep' },
};

export function ActivityRow(props: ActivityRowProps): React.ReactElement {
  const tokens = useTokens();
  const compact = useBreakpoint() === 'compact';
  const [expanded, setExpanded] = useState(false);
  const { bundle } = props;
  // ⚠️ FOR THE HOVER STYLE FUNCTION CANNOT REACH: each control's own nested
  // `Text` colour — see `NoteGroup.tsx`'s own `renameHovered`/`deleteHovered`
  // for the same fix. One row, one instance of each control, so a plain
  // boolean is enough per control.
  const [subjectHovered, setSubjectHovered] = useState(false);
  const [spaceLinkHovered, setSpaceLinkHovered] = useState(false);
  const [moreHovered, setMoreHovered] = useState(false);
  // ⚠️ THE ACTOR IS A `Text`, NOT A `Pressable` — `Pressable` cannot nest
  // inside `Text` (this file's own docblock on the actor-plus-sentence line),
  // so its hover has to come from `Text`'s own `onPointerEnter`/
  // `onPointerLeave` (`packages/ui/primitives.tsx`), not `Pressable`'s
  // `onHoverIn`/`onHoverOut`. Those two props type-checked on `Text` for
  // months without firing — `TextProps extends ViewProps`, and `Text` never
  // destructured them — fixed upstream; this is the first caller to rely on it.
  const [actorHovered, setActorHovered] = useState(false);

  const family = FAMILY[bundle.type];
  const railWidth = compact ? 26 : 34;
  const iconSize = compact ? 24 : 28;

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      gap: 10,
      paddingBlock: compact ? 10 : 12,
      paddingInline: compact ? 12 : 16,
      borderBottomWidth: props.last ? 0 : 1,
      borderBottomColor: tokens.line,
      borderStyle: 'solid',
    },
    rail: {
      width: railWidth,
      alignItems: 'flex-start',
    },
    icon: {
      width: iconSize,
      height: iconSize,
      borderRadius: iconSize / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: family !== undefined ? tokens[family.bg] : tokens['surface-2'],
    },
    iconGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: compact ? 12 : 13,
      // ⚠️ ICON-ONLY `<Text>` — pinned to its own fontSize, or the family
      // change shifts the glyph inside its line box.
      lineHeight: compact ? 12 : 13,
      color: family !== undefined ? tokens[family.fg] : tokens.muted,
    },
    body: {
      flex: 1,
      minWidth: 0,
    },
    line: {
      fontFamily: tokens['font-sans'],
      fontSize: 15,
      color: tokens.ink,
      lineHeight: 22,
    },
    actor: {
      fontFamily: tokens['font-sans'],
      fontWeight: 600,
      color: tokens.ink,
    },
    // `.tasks-activity-actor:hover { color: var(--ink-blue); text-decoration: underline; }`
    // (the deleted `app-activity.css:138` — preserved at `git show
    // d778ed4f77f8^:resources/css/app-activity.css`).
    actorHovered: {
      color: tokens['ink-blue'],
      textDecorationLine: 'underline',
    },
    said: {
      fontFamily: tokens['font-sans'],
      color: tokens['ink-soft'],
    },
    meta: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6,
      marginTop: 2,
    },
    metaText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
    },
    subjectGone: {
      fontStyle: 'italic',
      color: tokens.faint,
    },
    subjectLink: {
      color: tokens['ink-soft'],
    },
    // `.tasks-activity-task:hover { color: var(--ink-blue); text-decoration: underline; }`
    // (the deleted `app-activity.css:163` — preserved at `git show
    // d778ed4f77f8^:resources/css/app-activity.css`). `.tasks-activity-row.is-done
    // .tasks-activity-task` (three classes) outranks this rule's two, so a
    // done subject stays struck through and unaffected by hover — this array
    // reproduces that by putting `subjectDone` after this key.
    subjectLinkHovered: {
      color: tokens['ink-blue'],
      textDecorationLine: 'underline',
    },
    subjectDone: {
      color: tokens.faint,
      textDecorationLine: 'line-through',
    },
    dot: {
      width: 3,
      height: 3,
      borderRadius: 1.5,
      backgroundColor: tokens.faint,
    },
    space: {
      color: tokens.muted,
    },
    // `.tasks-activity-space:hover { color: var(--ink-blue); text-decoration: underline; }`
    // (the deleted `app-activity.css:165`).
    spaceHovered: {
      color: tokens['ink-blue'],
      textDecorationLine: 'underline',
    },
    time: {
      fontFamily: tokens['font-sans'],
      alignSelf: 'flex-start',
      paddingTop: 5,
      fontSize: 12,
      lineHeight: 18,
      color: tokens.faint,
    },
    more: {
      marginTop: 6,
    },
    moreSummaryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    moreCaret: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      // ⚠️ ICON-ONLY `<Text>` (the disclosure caret) — pinned to its own
      // fontSize, or the family change shifts the glyph inside its line box.
      lineHeight: 11,
      color: tokens.muted,
    },
    moreSummary: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      color: tokens.muted,
    },
    // `.tasks-activity-more > summary:hover { color: var(--ink-blue); }` (the
    // deleted `app-activity.css:182`) — no underline on this one, unlike the
    // two links above; the caret and the label are separate `<Text>`s here
    // where Blade's `<summary>` was one element, so both restate the colour.
    moreCaretHovered: {
      color: tokens['ink-blue'],
    },
    moreSummaryHovered: {
      color: tokens['ink-blue'],
    },
    moreList: {
      marginTop: 6,
      gap: 8,
    },
    moreLine: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 8,
      paddingBlock: 3,
    },
    moreLineGlyph: {
      width: 14,
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      // ⚠️ ICON-ONLY `<Text>` — pinned to its own fontSize, or the family
      // change shifts the glyph inside its line box.
      lineHeight: 12,
      color: tokens.faint,
    },
    moreLineText: {
      flex: 1,
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      color: tokens['ink-soft'],
    },
    moreLineTime: {
      marginLeft: 'auto',
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens.faint,
    },
  });

  return (
    <View style={styles.row} testID={`activity-row-${bundle.key}`}>
      <View style={styles.rail}>
        <View style={styles.icon}>
          <Text style={styles.iconGlyph}>{props.icon(bundle.glyph)}</Text>
        </View>
      </View>

      <View style={styles.body}>
        <Text style={styles.line}>
          {bundle.actor.href !== null ? (
            <Text
              role="link"
              onPress={() => props.onVisit(bundle.actor.href!)}
              accessibilityLabel={bundle.actor.name}
              onPointerEnter={() => setActorHovered(true)}
              onPointerLeave={() => setActorHovered(false)}
              testID={`activity-actor-${bundle.key}`}
              style={actorHovered ? [styles.actor, styles.actorHovered] : styles.actor}
            >
              {bundle.actor.name}
            </Text>
          ) : (
            <Text style={styles.actor} testID={`activity-actor-${bundle.key}`}>
              {bundle.actor.name}
            </Text>
          )}{' '}
          <Text style={styles.said}>{bundle.text}</Text>
        </Text>

        <View style={styles.meta}>
          {bundle.subject.href === null ? (
            <Text
              style={[
                styles.metaText,
                bundle.subject.gone && styles.subjectGone,
                bundle.subject.done && styles.subjectDone,
              ]}
              testID={`activity-subject-${bundle.key}`}
            >
              {bundle.subject.title}
            </Text>
          ) : (
            <Pressable
              role="link"
              onPress={() => props.onOpen(bundle.subject.href!)}
              accessibilityLabel={bundle.subject.title}
              onHoverIn={() => setSubjectHovered(true)}
              onHoverOut={() => setSubjectHovered(false)}
              testID={`activity-subject-${bundle.key}`}
            >
              <Text
                style={[
                  styles.metaText,
                  styles.subjectLink,
                  subjectHovered && !bundle.subject.done && styles.subjectLinkHovered,
                  bundle.subject.done && styles.subjectDone,
                ]}
              >
                {bundle.subject.title}
              </Text>
            </Pressable>
          )}

          {bundle.space !== null && (
            <>
              <View style={styles.dot} />
              <Pressable
                role="link"
                onPress={() => props.onVisit(bundle.space!.href)}
                accessibilityLabel={bundle.space.name}
                onHoverIn={() => setSpaceLinkHovered(true)}
                onHoverOut={() => setSpaceLinkHovered(false)}
                testID={`activity-space-${bundle.key}`}
              >
                <Text style={[styles.metaText, styles.space, spaceLinkHovered && styles.spaceHovered]}>
                  {bundle.space.name}
                </Text>
              </Pressable>
            </>
          )}
        </View>

        {bundle.more !== null && (
          <View style={styles.more}>
            <Pressable
              accessibilityState={{ expanded }}
              onPress={() => setExpanded((was) => !was)}
              onHoverIn={() => setMoreHovered(true)}
              onHoverOut={() => setMoreHovered(false)}
              testID={`activity-more-toggle-${bundle.key}`}
            >
              <View style={styles.moreSummaryRow}>
                <Text style={moreHovered ? [styles.moreCaret, styles.moreCaretHovered] : styles.moreCaret}>
                  {props.icon(expanded ? 'fas fa-caret-down' : 'fas fa-caret-right')}
                </Text>
                <Text style={moreHovered ? [styles.moreSummary, styles.moreSummaryHovered] : styles.moreSummary}>
                  {bundle.more.label}
                </Text>
              </View>
            </Pressable>

            {expanded && (
              <View style={styles.moreList} testID={`activity-more-list-${bundle.key}`}>
                {bundle.more.lines.map((line, index) => (
                  <View key={index} style={styles.moreLine}>
                    <Text style={styles.moreLineGlyph}>{props.icon(line.glyph)}</Text>
                    <Text style={styles.moreLineText}>{line.text}</Text>
                    <Text style={styles.moreLineTime}>{line.time}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </View>

      <Text style={styles.time} accessibilityLabel={bundle.at}>
        {bundle.time}
      </Text>
    </View>
  );
}
