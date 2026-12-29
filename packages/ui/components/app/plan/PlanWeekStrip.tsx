/**
 * The week strip of day pills — the Tier A twin of `plan.blade.php:660-723`'s
 * `<nav class="tasks-plan-week">`: seven links, each a day-of-week, a
 * day-of-month, a load bar normalised against the week's own busiest day, a
 * total and a hidden sentence.
 *
 * ⚠️ ALL SEVEN ALWAYS RENDER — `plan.blade.php`'s own rule (`:151-159` in the
 * page's top `@php`): "THE PILLS ARE HIDDEN, NEVER DROPPED." A day behind us
 * still gets a node; `hidden` on the prop just says whether it starts folded
 * away, matching what the SERVER would draw before any script runs.
 *
 * ⚠️ `hidden` IS STATIC HERE, ON PURPOSE — this component owns no
 * `localStorage` and no toggle state. Every pill's `hidden` is
 * `weekHides && pill.isPast && !weekOpen`, computed in `PlanHeadHost.tsx`
 * (batch 13e's own `WEEK_KEY`/`storedWeek()`/`rememberWeek()`) and handed
 * down already-resolved — the toggle BUTTON itself lives in `PlanTools`.
 *
 * ⚠️ `renderLink`, NOT A BARE `<a>` — the identical reason `PlanStepper`
 * gives: every pill is a real, ⌘-clickable navigation link
 * (`plan.blade.php:679`), and `hidden` has to reach the actual DOM node
 * `renderLink` builds (a React `hidden` prop on a plain `<a>`, which
 * `uikit.min.css`'s `[hidden]{display:none!important}` already governs) —
 * Tier A itself may not draw one.
 *
 * ⚠️ `stretch` MAKES THE ANCHOR GROW, NOT THIS FILE'S OWN `<View>` —
 * REPRODUCED on the running page at 1440px: the strip was 1162px wide, its
 * pills 27–43px each, stopping at x≈486. `renderLink`'s anchor (a real
 * `<a>`, `PlanHeadHost.tsx:303`'s own `renderLink`) is the strip's actual
 * flex child; a `flexGrow`/`flexBasis` written on the `<View>` INSIDE it, as
 * this file used to, never reaches the browser's flex algorithm — the
 * anchor reports `display: block; flex-grow: 0; flex-basis: auto`
 * regardless of what its content does. Tier A may not style that anchor
 * directly (it may not touch the DOM), so `stretch` on
 * `PlanWeekStripLinkOptions` is the seam: `renderLink` in `PlanHeadHost.tsx`
 * applies the real CSS there. See the `styles.strip`/`styles.pill` comments
 * below for where the growth and the 22rem cap now actually live.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface PlanWeekStripLinkOptions {
  accessibilityLabel?: string;
  title?: string;
  testID?: string;
  ariaCurrent?: boolean;
  hidden?: boolean;
  dataSet?: Record<string, string | number>;
  /**
   * This pill's anchor must be the strip's growing flex item —
   * `.tasks-plan-week`'s own `grid-auto-columns: minmax(0, 22rem)`
   * (`app.css:13804`): equal share of the row, capped at 22rem, `min-width:
   * 0` so a long pill cannot push the row wide. See this file's own top
   * docblock's `stretch` paragraph for why this cannot be a style on the
   * `<View>` this file draws, and `PlanHeadHost.tsx`'s `renderLink` for
   * where the real CSS lands. Always `true` here — every pill grows,
   * `hidden` (above) is the only thing that ever takes one out of the row.
   */
  stretch?: boolean;
}

export interface PlanWeekStripPill {
  /** `Y-m-d`. */
  day: string;
  /** The weekday abbreviation, already locale-formatted — `Carbon::translatedFormat('D')`'s twin, see `usePlanHeadFormat.ts`'s own `planPillDow`. */
  dow: string;
  /** The day-of-month, no leading zero — `Carbon::format('j')`. */
  dateNumber: string;
  href: string;
  isShown: boolean;
  isToday: boolean;
  /** The FACT — `data-plan-past`'s own source, independent of `hidden` below (`plan.blade.php:687-688`). */
  isPast: boolean;
  /** The STATE — `weekHides && isPast`, whether this pill starts folded away. See this file's own top docblock. */
  hidden: boolean;
  over: boolean;
  /** 0-100, already normalised server-side (`PlannerWeek::strip()`). */
  load: number;
  /** `''` when the day's total is 0 — `plan.blade.php:714-715`. */
  totalText: string;
  /** The tooltip AND the hidden sentence, one string for both — `usePlanHeadFormat.ts`'s own `planPillSaid`. */
  saidText: string;
}

export interface PlanWeekStripProps {
  /** `app.plan_week_nav`. */
  ariaLabel: string;
  pills: PlanWeekStripPill[];
  renderLink: (href: string, content: React.ReactNode, options?: PlanWeekStripLinkOptions) => React.ReactNode;
  testID?: string;
}

export function PlanWeekStrip(props: PlanWeekStripProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    // `.tasks-plan-week` — `app.css:13804-13810`: seven equal tracks sharing
    // the row, each capped at `minmax(0, 22rem)`, `gap: .35rem` = 5.6.
    // ⚠️ SUPERSEDES THIS PARAGRAPH'S OWN EARLIER CLAIM — a prior revision
    // called a wrapping row here "the honest flex approximation" of the
    // grid, with `flexGrow`/`flexBasis` on `styles.pill` below doing the
    // growing. Measured on the running page, that never worked: `styles
    // .pill` is a `<View>` INSIDE `renderLink`'s anchor, not the anchor
    // itself, and the anchor — a real `<a>` — is the strip's actual flex
    // child. This row only gaps now; the growth and the 22rem cap live on
    // the anchor, via `PlanWeekStripLinkOptions.stretch` (see this file's
    // own top docblock and `PlanHeadHost.tsx`'s `renderLink`).
    //
    // ⚠️ `flexWrap: 'wrap'` BELOW IS DEAD CODE, KNOWINGLY LEFT IN —
    // `WEEK_PILL_STRETCH_STYLE` (`PlanHeadHost.tsx`) gives every anchor
    // `flexBasis: 0`, so each pill's HYPOTHETICAL main size (the figure the
    // flex algorithm sums to decide whether a line overflows) is zero
    // regardless of content; seven zeros can never exceed the row's width,
    // so this row can never produce a second line no matter how narrow the
    // strip gets or how long a pill's text runs. `flex-basis: 0` is load
    // -bearing precisely BECAUSE it forces that (see `WEEK_PILL_STRETCH
    // _STYLE`'s own docblock: "none starts ahead on content size"), so
    // wrapping and equal-share growth are mutually exclusive on this row —
    // fixing the growth is what killed the wrap. Kept rather than dropped:
    // it costs nothing while dead, and dropping it is a real decision for
    // whoever next changes `WEEK_PILL_STRETCH_STYLE`'s `flexBasis` — if
    // that ever stops being 0, this line stops being dead code too.
    strip: { flexDirection: 'row', flexWrap: 'wrap', gap: 5.6 },
    // `.tasks-plan-pill` — `app.css:13812-13824`: column, centred, `gap: .2rem` = 3.2,
    // `padding: .4rem .25rem .35rem` ≈ 6.4/4/5.6, 1px border, 8px radius, `--surface-2`.
    // ⚠️ NO `flexGrow`/`flexBasis` HERE — see `strip`'s own comment just
    // above. This `<View>` fills the anchor's width for free: the anchor is
    // itself a flex container in the COLUMN direction (`stretch`'s own
    // style), whose default `align-items: stretch` sizes this, its one
    // child, to 100%.
    pill: {
      flexDirection: 'column',
      alignItems: 'center',
      gap: 3.2,
      paddingTop: 6.4,
      paddingHorizontal: 4,
      paddingBottom: 5.6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 8,
      backgroundColor: tokens['surface-2'],
    },
    pillToday: { borderColor: tokens['line-strong'] },
    // `.tasks-plan-pill.is-current` — `app.css:13831-13836`: forest border + tint + ink text.
    pillCurrent: { borderColor: tokens.forest, backgroundColor: tokens['forest-tint'] },
    dow: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      textTransform: 'uppercase',
      letterSpacing: 0.56,
      color: tokens['ink-soft'],
    },
    dowCurrent: { color: tokens.ink },
    date: { fontFamily: tokens['font-sans'], fontSize: 15.2, fontWeight: '600', color: tokens['ink-soft'] },
    dateCurrent: { color: tokens.ink },
    // `.tasks-plan-pill-bar` — `app.css:13845-13852`: 100% wide, 4px tall, 2px radius, `--line` track.
    bar: { width: '100%', height: 4, borderRadius: 2, backgroundColor: tokens.line, overflow: 'hidden' },
    load: { height: '100%', backgroundColor: tokens.forest },
    // `.tasks-plan-pill.is-over .tasks-plan-pill-load` — `app.css:13867`.
    loadOver: { backgroundColor: tokens['gold-ink'] },
    // `.tasks-plan-pill-total` — `app.css:13880-13886`: `.62rem` = 9.92, `--muted`, `min-height: 1em`.
    total: { fontFamily: tokens['font-sans'], fontSize: 9.92, lineHeight: 14, color: tokens.muted, minHeight: 14 },
    totalCurrent: { color: tokens['ink-soft'] },
    totalOver: { color: tokens['gold-ink'] },
    srOnly: { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden' },
  });

  return (
    <View role="navigation" accessibilityLabel={props.ariaLabel} style={styles.strip} testID={props.testID}>
      {props.pills.map((pill) => {
        const dateStyle = [styles.date, pill.isShown && styles.dateCurrent];
        const dowStyle = [styles.dow, pill.isShown && styles.dowCurrent];
        const totalStyle = [styles.total, pill.isShown && styles.totalCurrent, pill.over && styles.totalOver];

        return (
          <React.Fragment key={pill.day}>
            {props.renderLink(
              pill.href,
              <View
                style={[styles.pill, pill.isToday && styles.pillToday, pill.isShown && styles.pillCurrent]}
                dataSet={pill.over ? { planPillOver: '' } : undefined}
              >
                <Text style={dowStyle}>{pill.dow}</Text>
                <Text style={dateStyle}>{pill.dateNumber}</Text>
                <View style={styles.bar} aria-hidden>
                  <View style={[styles.load, pill.over && styles.loadOver, { width: `${Math.max(0, Math.min(100, pill.load))}%` }]} />
                </View>
                <Text
                  style={totalStyle}
                  aria-hidden
                  testID={props.testID === undefined ? undefined : `${props.testID}-pill-${pill.day}-total`}
                >
                  {pill.totalText}
                </Text>
                <Text style={styles.srOnly}>{pill.saidText}</Text>
              </View>,
              {
                accessibilityLabel: pill.saidText,
                title: pill.saidText,
                ariaCurrent: pill.isShown,
                hidden: pill.hidden,
                stretch: true,
                testID: props.testID === undefined ? undefined : `${props.testID}-pill-${pill.day}`,
                dataSet: { planPill: pill.day, ...(pill.isPast ? { planPast: '' } : {}) },
              }
            )}
          </React.Fragment>
        );
      })}
    </View>
  );
}
