/**
 * The calendar's own bar: which window, and nothing else — the Tier A twin of
 * `resources/views/app/partials/calendar-nav.blade.php`. Stage 4a, batch B;
 * re-laid out on Apple Calendar's own model by the calendar-scroll plan
 * (`dev-docs/2026-09-26-calendar-scroll-and-arrange.md`, decision D, step 1).
 *
 * ⚠️ LAYOUT, LEFT TO RIGHT — decision D's own words: the window's `label`
 * (20px, 700) on the left, a flexible gap, the drag-hint disclosure (`hint`,
 * a caller-built node — this file renders no `MineBoardHint` of its own, see
 * that prop's docblock), the `days` window's span ± stepper when present, and
 * finally the `‹ Today ›` pill group at the right — prev and next as round
 * icon pills, "Today" a pill between them. `days` span step 4/PLAN aside, this
 * is the WHOLE of Apple Calendar's own nav row.
 *
 * ⚠️ TODAY IS ALWAYS DRAWN NOW (§7 T) — `current` is no longer nullable.
 * `here` (`calendar->isCurrent()`) says whether it is INERT instead: a `View`
 * carrying the same label, out of the tab order and not a link, rather than a
 * link removed outright — Apple's own pill never disappears, it just stops
 * doing anything once the reader is already looking at it.
 *
 * ⚠️ PREV / NEXT / TODAY / SPAN ± ARE REAL, ⌘-CLICKABLE `<a href>`s, never
 * buttons — `calendar-nav.blade.php`'s own words: "LINKS, NOT BUTTONS…the
 * window is a URL, the whole grid changes, and a script that redrew it in
 * place would be a second renderer to keep in step with the first." Tier A
 * cannot build one itself: `packages/ui/primitives.tsx`'s own `href` docblock
 * says a `Pressable` wired to both `href` and `onPress` navigates TWICE (once
 * via the anchor, once via whatever `onPress` does). So every link here
 * crosses through `renderLink`, the same injection `MineColumnHead.tsx`'s
 * `MineColumnHeadMenu.renderLink` already uses for its sort links — built by
 * Tier B with `web/nav.ts`'s `handleVisit` bound to the real anchor's ref.
 * The one exception is the inert Today pill (`here === true`), which is a
 * `View`, never an anchor at all — see above.
 *
 * ⚠️ GLYPHS AND LABELS, NEVER CHOSEN ON MEANING — `fa-chevron-left`/
 * `fa-chevron-right` for prev/next, `fa-minus`/`fa-plus` for the span
 * stepper, copied from `calendar-nav.blade.php`'s own `$steps` table. Every
 * label (including "Today") is resolved server-side by whoever composes this
 * component — this file calls no translator (`TierAStaysPortableTest` refuses
 * `PijuT` outright).
 *
 * ⚠️ THE INERT SPAN STEP IS A `View`, NOT A LINK — `calendar-nav.blade.php:
 * 131-134,148-151`'s own `<span class="…is-spent" aria-hidden="true">`: at
 * `MIN_SPAN`/`MAX_SPAN` the URL `widened()` would answer is the one already on
 * screen (`CalendarWindow` clamps rather than refusing), so a live link there
 * would announce a control that reloads the same page. `aria-disabled` on a
 * focusable node announces a control that does nothing; this is simply not
 * one — `aria-hidden`, out of the tab order, exactly as Blade draws it.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface MineCalendarNavLinkOptions {
  accessibilityLabel?: string;
  title?: string;
  testID?: string;
  dataSet?: Record<string, string | number>;
}

/** A finished destination — href and its own accessible name, both already resolved by the caller. */
export interface MineCalendarNavLink {
  href: string;
  /** Doubles as the visible word on the "current" link and as every other link's `aria-label`. */
  label: string;
}

/** One end of the `days` window's span stepper. `null` (not this type) is the "is-spent", inert state — see this file's own top docblock. */
export interface MineCalendarNavStep {
  href: string;
  /** `app.calendar_days_fewer`/`app.calendar_days_more` — both the `aria-label` and the UIkit tooltip text (`calendar-nav.blade.php:127-128,144-145`, `uk-tooltip` beside `aria-label`, the same pairing `ScheduleCalendar.tsx`'s own nav buttons draw with `data-tip`). */
  label: string;
}

export interface MineCalendarNavSpan {
  count: number;
  /** `app.calendar_days_of` with `:count` filled in — the `role="group"`'s own name, said once rather than on a bare numeral. */
  groupLabel: string;
  fewer: MineCalendarNavStep | null;
  more: MineCalendarNavStep | null;
}

export interface MineCalendarNavProps {
  /** `calendar->label()` — the window's own name, e.g. "September 2026". */
  label: string;
  /** `app.previous_year`/`previous_month`/`previous_week`/`previous_days`/`previous_day`, whichever `calendar.mode` picks. */
  previous: MineCalendarNavLink;
  /** `app.next_year`/`next_month`/`next_week`/`next_days`/`next_day`. */
  next: MineCalendarNavLink;
  /** `app.today` — always present now (§7 T). Drawn as a link unless `here`, in which case it is the same label, inert. */
  current: MineCalendarNavLink;
  /** `calendar->isCurrent()` — true draws `current` as an inert `View`, never a link (see this file's own top docblock). */
  here: boolean;
  /** `null` on every window but `days` (`calendar-nav.blade.php:114`). */
  span: MineCalendarNavSpan | null;
  /**
   * The drag-hint disclosure, built and owned by the caller (`MineBoardHint`
   * fed one of `calendar_drag_hint`/`days_drag_hint`/`agenda_drag_hint`,
   * `null` on a year or when the reader may not edit) — this file only places
   * it, between the flexible gap and the span/pills (decision D's own
   * layout). Absent draws nothing, same as `null`.
   */
  hint?: React.ReactNode;
  /** A real, ⌘-clickable anchor — see this file's own top docblock. */
  renderLink: (href: string, content: React.ReactNode, options?: MineCalendarNavLinkOptions) => React.ReactNode;
  /** `(glyph: string) => ReactNode` — the same injection every other Tier A component in this tree takes; this file renders no Font Awesome tag of its own. */
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

export function MineCalendarNav(props: MineCalendarNavProps): React.ReactElement {
  const tokens = useTokens();

  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const styles = StyleSheet.create({
    // The Apple Calendar row: label, a flexible gap, hint/span, then the pills.
    // ⚠️ `width: '100%'` IS LOAD-BEARING — this is the lone flex item of its
    // caller's own row (`navRow` in every host), and a lone flex item's main-
    // axis size is its own content's, not its parent's, unless told
    // otherwise: without this, on a phone with a long `days` label this bar
    // grew past its 350px-wide parent instead of wrapping inside it, and
    // `.tasks-pane`'s `overflow-x: hidden` clipped the `›` pill off-screen —
    // found on `?view=calendar&cal=days` at 390px, step 1.
    bar: { paddingVertical: 10, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4.8, width: '100%' },
    // The gap itself — an invisible spacer, not `marginLeft: 'auto'` on the
    // pills, so `hint`/`span` (which sit AFTER it in source order) are pushed
    // right along with the pills rather than left with the label.
    spacer: { flexGrow: 1, flexShrink: 1, minWidth: 8 },
    // `label` (20px, 700) — decision D. Natural width, not `.tasks-calendar-
    // month`'s fixed `11rem`: Apple's own title is never padded out.
    label: {
      flexShrink: 1,
      fontFamily: tokens['font-sans'],
      fontSize: 20,
      fontWeight: '700',
      color: tokens.ink,
    },
    // `.tasks-calendar-span` — `role="group"`, a tight row.
    span: { flexDirection: 'row', alignItems: 'center', gap: 4.8 },
    // `.tasks-calendar-span-step` — `app.css:1441-1451`: 22×22px.
    spanStep: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
    spanStepSpent: { opacity: 0.35 },
    spanStepGlyph: { fontFamily: tokens['font-sans'], fontSize: 10.5, color: tokens.muted },
    spanCount: {
      minWidth: 16,
      textAlign: 'center',
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      fontWeight: '700',
      color: tokens.ink,
    },
    // The pill group — `‹ Today ›`, all at the right (decision D).
    pills: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    // Prev/next: round icon pills, Apple's own shape.
    // ⚠️ `tokens['surface-2']` WAS THE FILL HERE — on `paper` (the toolbar's
    // own background) the two sit at ~1.02:1, the pills read as invisible in
    // light theme. `tokens.line` is a step darker in both themes and stays
    // legible without a border.
    navButton: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: tokens.line },
    navGlyph: { fontFamily: tokens['font-sans'], fontSize: 12, color: tokens.ink },
    // Today: the same pill, wide enough for its word.
    todayPill: { height: 28, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: tokens.line },
    // Inert Today reads its own `muted` text colour already — no separate
    // `opacity` on top, which used to mute the pill's fill along with it.
    todayLabel: { fontFamily: tokens['font-sans'], fontSize: 12.8, fontWeight: '600', color: tokens['accent-deep'] },
    todayLabelInert: { color: tokens.muted },
  });

  return (
    <View style={styles.bar} testID={props.testID} dataSet={{ mineCalNav: '' }}>
      <Text style={styles.label} dataSet={{ mineCalNavLabel: '' }} numberOfLines={1} testID={part('label')}>
        {props.label}
      </Text>

      <View style={styles.spacer} dataSet={{ mineCalNavGap: '' }} aria-hidden />

      {/* ⚠️ THE PHONE BREAK (§7 Tp) — CSS-only, `shared/mine.css`'s twin of
          `.tasks-toolbar-break` (`mine.css:743-749`): a zero-height, 100%-
          basis item that forces everything ordered after it onto its own
          row. Only a `[data-mine-cal-nav-*]` phone rule gives it an `order`
          between the pills and the hint/span, moving them to row two — this
          file never asks the viewport. Drawn only when there is something
          for that second row to hold (a year with no hint and no span draws
          neither), or a phone would show an empty line under "Today". */}
      {(props.hint || props.span !== null) && <View dataSet={{ mineCalNavBreak: '' }} aria-hidden />}

      {props.hint && <View dataSet={{ mineCalNavHint: '' }}>{props.hint}</View>}

      {props.span !== null && (
        <View role="group" accessibilityLabel={props.span.groupLabel} style={styles.span} dataSet={{ mineCalNavSpan: '' }} testID={part('span')}>
          {props.span.fewer !== null ? (
            props.renderLink(
              props.span.fewer.href,
              <Text style={styles.spanStepGlyph} aria-hidden>
                {props.icon('fas fa-minus')}
              </Text>,
              {
                accessibilityLabel: props.span.fewer.label,
                title: props.span.fewer.label,
                testID: part('span-fewer'),
                // ⚠️ FIX-OF-THE-FIX ROUND — WAS MISSING ENTIRELY. Blade draws
                // BOTH attributes on this exact anchor
                // (`calendar-nav.blade.php:127-128`), and `calendar-view.js`'s
                // own click handler reads them off the link that was
                // actually pressed (`:176-177`) — never off `props.span`
                // alone, since this bare prop carries no mode string of its
                // own to state. `'days'` is `CalendarWindow::MODE_DAYS`
                // (`app/Services/CalendarWindow.php:45`) copied verbatim,
                // never chosen on meaning, matching this file's own glyph
                // discipline; `props.span.count` is the width ON SCREEN, so
                // one fewer is the width this link is ABOUT to draw.
                dataSet: { calendarMode: 'days', calendarDays: props.span.count - 1 },
              }
            )
          ) : (
            <View aria-hidden style={[styles.spanStep, styles.spanStepSpent]} testID={part('span-fewer-spent')}>
              <Text style={styles.spanStepGlyph}>{props.icon('fas fa-minus')}</Text>
            </View>
          )}

          <Text style={styles.spanCount} testID={part('span-count')}>
            {props.span.count}
          </Text>

          {props.span.more !== null ? (
            props.renderLink(
              props.span.more.href,
              <Text style={styles.spanStepGlyph} aria-hidden>
                {props.icon('fas fa-plus')}
              </Text>,
              {
                accessibilityLabel: props.span.more.label,
                title: props.span.more.label,
                testID: part('span-more'),
                // See the `fewer` branch above — the identical pair, one wider.
                dataSet: { calendarMode: 'days', calendarDays: props.span.count + 1 },
              }
            )
          ) : (
            <View aria-hidden style={[styles.spanStep, styles.spanStepSpent]} testID={part('span-more-spent')}>
              <Text style={styles.spanStepGlyph}>{props.icon('fas fa-plus')}</Text>
            </View>
          )}
        </View>
      )}

      <View style={styles.pills} dataSet={{ mineCalNavPills: '' }} testID={part('pills')}>
        {props.renderLink(
          props.previous.href,
          <View style={styles.navButton}>
            <Text style={styles.navGlyph} aria-hidden>
              {props.icon('fas fa-chevron-left')}
            </Text>
          </View>,
          { accessibilityLabel: props.previous.label, title: props.previous.label, testID: part('prev') }
        )}

        {props.here ? (
          // A role-less `View` with an `accessibilityLabel` draws no
          // accessible name at all (a label needs a role to attach to) — the
          // same `disabled` `Pressable` + `role`/`accessibilityState` pairing
          // `MineGroupPanel.tsx`'s own inert row uses for a link with nowhere
          // to go, since Blade draws this pill as `<a aria-disabled="true">`,
          // never a plain `<span>` (`calendar-nav.blade.php`'s own current
          // link, "already open" — see this file's own top docblock).
          <Pressable
            disabled
            role="link"
            accessibilityState={{ disabled: true }}
            accessibilityLabel={props.current.label}
            style={styles.todayPill}
            testID={part('today')}
          >
            <Text style={[styles.todayLabel, styles.todayLabelInert]}>{props.current.label}</Text>
          </Pressable>
        ) : (
          props.renderLink(
            props.current.href,
            <View style={styles.todayPill}>
              <Text style={styles.todayLabel}>{props.current.label}</Text>
            </View>,
            { accessibilityLabel: props.current.label, title: props.current.label, testID: part('today') }
          )
        )}

        {props.renderLink(
          props.next.href,
          <View style={styles.navButton}>
            <Text style={styles.navGlyph} aria-hidden>
              {props.icon('fas fa-chevron-right')}
            </Text>
          </View>,
          { accessibilityLabel: props.next.label, title: props.next.label, testID: part('next') }
        )}
      </View>
    </View>
  );
}
