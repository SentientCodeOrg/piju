/**
 * Activity — the product's record: what happened, across every task a reader
 * may see. The Tier A view `resources/views/app/activity.blade.php` (269
 * lines) and its included `partials/activity-rows.blade.php` (182) are being
 * replaced by; `resources/js/web/screens/App/Activity.tsx` is the container
 * that will own Inertia, the "seen" mark and the partial-reload pager, and
 * hand this file props and callbacks. See
 * `/private/tmp/…/activity-props-contract.md` for the shape both sides build
 * against — every interface below is copied from it verbatim, the same
 * discipline `StatsView.tsx` followed for page 1.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` and `resources/js/ui/system/`'s shared
 * vocabulary only. Every sentence, date, time, count and href already arrived
 * finished — this file prints what it is given, decides only which callback a
 * link fires, and never inspects an href's shape.
 *
 * ⚠️ THIS FILE DRAWS ONLY THE RECORD ITSELF — the masthead chips (`chips`),
 * the three filter selects (`filters`), the board's view-switch (`tabs`) and
 * the workspace lens note (`lensNote`) are on `ActivityProps` because they
 * are on the wire, but none of the four is drawn here. `chips` is the
 * app-bar's job, `filters`/`tabs` are Tier B leaves
 * (`web/app/ActivityFilters.tsx`, `web/app/ViewSwitch.tsx`) the container
 * composes beside this view, and `lensNote` is `./LensNote` — a sibling
 * component the container draws with, not a branch inside this one. What is
 * left, and everything `ActivityViewProps` actually takes, is the narrowed
 * line, the empty state, the list of bundles and the "Show more" foot — the
 * part of `.tasks-pane--stack.tasks-activity` between the filter form and the
 * page's end.
 *
 * ⚠️ THE LIST WINS IF BOTH BRANCHES SOMEHOW APPLY. The server sends `empty`
 * only when `bundles` is `[]` (see the contract's own note on the field), so
 * the two are never both meaningful at once — but a defensive `bundles.length
 * > 0` check on top of `empty !== null` means a future bug on the PHP side
 * (both set) draws the record rather than hiding it behind an "empty" sentence
 * that would be a lie.
 *
 * ⚠️ DAY HEADINGS AND THE DIVIDER ARE DERIVED HERE, NOT ON THE WIRE. The
 * contract's own note: walk `bundles` in order, draw a `DayHeading` whenever
 * `day.key` differs from the previous bundle's (or before the first), and
 * draw the divider immediately above the one bundle whose `newAbove` is true.
 * Nothing about either is computed from `at` in the browser — the key
 * comparison is the whole rule.
 *
 * ⚠️ `overflow: 'hidden'` ON THE LIST CARD IS SAFE HERE, WHERE IT WAS REFUSED
 * IN BLADE. `resources/css/app-activity.css`'s own comment says `.tasks-
 * activity-list` carries no `overflow: hidden` because an ancestor with any
 * overflow but `visible` becomes the sticky scrollport, and a scrollport that
 * does not scroll makes `position: sticky` inert — so the day headings would
 * scroll away instead of sticking. `DayHeading` never sticks (see its own
 * docblock: `position: sticky` is refused by `@piju/ui`'s style guard, so this
 * is a recorded difference from Blade, not an oversight), which is exactly
 * what removes the constraint that rule was protecting against — so the
 * corners are clipped the ordinary way instead of rounding only the first and
 * last child.
 *
 * ⚠️ NO SHADOW ON THE LIST CARD OR THE EMPTY CARD, MATCHING `StatsView`'S OWN
 * CARDS. `--shadow-sm` is a two-layer CSS `box-shadow` string baked in
 * `resources/js/tokens.ts`, not the four `shadow*` numbers React Native
 * actually has (`packages/ui/style.ts` refuses `boxShadow` outright) — the
 * same trade `ui/system/StatCard.tsx` already records for this exact token.
 * The border carries the card's edge alone.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { ActivityRow } from './ActivityRow';
import { DayHeading } from './DayHeading';
import { Button } from '../system/index';
import type { MineCalendarViewMode } from './mine/MineCalendarDetails';

/** One event after the head line — Blade's `<li>` under "N more changes". */
export interface ActivityLine {
  glyph: string; // TaskEventSentence::icon(type), e.g. 'fas fa-check'
  text: string; // the finished sentence
  time: string; // 'H:i' — substr($line['at'], 11, 5)
}

export interface ActivityLink {
  label: string;
  href: string;
}

export interface ActivityBundle {
  /** Unique across the whole record: "{at}|{subject}|{actorId}" where subject is "t{taskId}", "s{spaceId}" or "w{workspaceId}". React's key. */
  key: string;
  /** The day the row belongs under. `key` is 'Y-m-d'; `label` is __('app.activity_today') / __('app.activity_yesterday') / Formatter::date($day) — the partial's own $dayLabel. */
  day: { key: string; label: string };
  /** Draw "New since you last looked" ABOVE this row. True on at most ONE bundle per page, never on a cursor page: the first bundle whose `at <= lastSeen` (string compare on 'Y-m-d H:i', as the partial did), and only when lastSeen is not null (index() only — forSpace() passes null). */
  newAbove: boolean;
  /** The head line's event_type — `$bundle['lines'][0]['type']`. The view maps three families to a colour (see ActivityRow); everything else is neutral. */
  type: string;
  /** The head line's glyph — `$bundle['icon']`. */
  glyph: string;
  /** `href` is route('app.activity', $query + ['actor' => id]) when actor.id > 0, else null (a plain name, no link). */
  actor: { name: string; href: string | null };
  /** The head sentence — `$bundle['text']`. */
  text: string;
  /**
   * What the row is about, and where it opens.
   *  kind: 'workspace' when $bundle['is_workspace'] (a row about the workspace itself — who
   *        joined it, and by which door: task_id AND space_id are both null on those, and only
   *        an admin of that workspace is served one), 'board' when $bundle['is_board'], else 'task'
   *  title: $bundle['task']['title'] (already the board's or the workspace's name on those rows)
   *  href:  null when !$bundle['exists'] (the subject is gone: words, not a link), and null
   *         on a workspace row the reader is not currently acting in — `/workspace/people`
   *         is gated on the SESSION's workspace, so a link there would be a 403;
   *         route('app.workspace.people', ['workspace' => id]) on a workspace row when
   *         $bundle['workspace_id'] is TenantContext::applied();
   *         url(space_path(['id' => space_id, 'name' => title])) on a board row;
   *         url('/t/' . id) on a task row
   *  gone:  !$bundle['exists']
   *  done:  $bundle['task']['completed'] — the task is finished NOW (strike-through title)
   */
  subject: { kind: 'task' | 'board' | 'workspace'; title: string; href: string | null; gone: boolean; done: boolean };
  /**
   * The "which board" chip after the subject. null when the page is narrowed to one
   * board (Blade's $onBoard: `($query['space'] ?? null) !== null` — the app-wide page
   * under ?space= AND the board tab) or when space_name is ''. href is
   * route('app.activity', $query + ['space' => space_id]).
   */
  space: { name: string; href: string } | null;
  /** 'H:i' — substr($at, 11, 5). Drawn at the row's end. */
  time: string;
  /** 'Y-m-d H:i' — the full moment, for the time's accessible label. */
  at: string;
  /** null when $bundle['more'] === 0. label is trans_choice('app.activity_more_changes', $more, ['count' => $more]); lines are $bundle['lines'] from index 1 on. */
  more: { label: string; lines: ActivityLine[] } | null;
}

export interface ActivityOption {
  value: string; // '' for "Every board" / "Everything"; a board id or a kind key or a day count as a string otherwise
  label: string;
  /** The page with THIS option chosen and every other filter as it is — what submitting the Blade form with this select changed would have loaded. See "Option hrefs" in the contract. */
  href: string;
}

export interface ActivityGroup {
  /** A workspace's name when the reader is in several (Blade's <optgroup>); null for the single flat list. */
  label: string | null;
  options: ActivityOption[];
}

export interface ActivityFilters {
  /** null on a board's own tab (the board is not a choice there). `all` is the "Every board" option, drawn first and outside the groups. */
  board: { label: string; value: string; all: ActivityOption; groups: ActivityGroup[] } | null;
  /** value '' or one of the six kind keys; options: "Everything" first, then __('app.activity_kind_' . key) for each of done, said, when, who, where, new — in that order. */
  kind: { label: string; value: string; options: ActivityOption[] };
  /** value: the days as a string ('30'); options: the four windows, labels trans_choice('app.activity_window_days', n, ['count' => n]). */
  window: { label: string; value: string; options: ActivityOption[] };
}

export interface ActivityTab {
  /** The SpaceTabs::CATALOGUE key: 'board' | 'list' | 'calendar' | 'timeline' | 'notes' | 'files' | 'activity'. */
  key: string;
  /** 'fas ' . the catalogue's icon — a full class string. */
  glyph: string;
  label: string;
  /** The board tab is the BARE space URL (no ?view=); every other tab is $spaceUrl?view={key}, both carrying $boardQuery — the partial's $viewHref closure exactly. */
  href: string;
  /** true for 'activity' — the tab this page is on. Drawn lit and inert. */
  current: boolean;
  /** true iff key is in SpaceTabs::REACT_VIEWS (a NEW const, `['activity']` today) — NEVER from Chrome::isReact() (sub-plan §3.7). */
  inertia: boolean;
  /** The calendar tab only: `CalendarWindow::MODES`, each the tab's href plus `cal=` — its dropdown off the calendar. */
  modes?: readonly MineCalendarViewMode[];
  /** The dropdown's own name (`app.calendar_window`) — its caret and group, never the tab's word again. */
  modesLabel?: string;
}

export interface ActivityLabels {
  more: string; // __('app.activity_more')            — the "Show more" button
  loadFailed: string; // __('app.js.activity_load_failed')  — the flash when a page fails to load
  newAbove: string; // __('app.activity_new_above')       — the divider's word
}

export interface ActivityProps {
  bundles: ActivityBundle[]; // Inertia::merge(...) — appended on a partial reload
  cursor: string | null; // TaskActivityFeed::for()'s cursor; null = the record ends here (no "Show more")
  /** The masthead chips: `window` is trans_choice('app.activity_window_days', $days, ['count' => $days]); `lastLooked` is __('app.activity_last_looked', ['at' => $lastSeen->format('Y-m-d H:i')]) on index() when the mark exists, else null (always null on a board tab). */
  chips: { window: string; lastLooked: string | null };
  /** "Showing only Marta." + "Show everyone". null unless ?actor= is set. text is __('app.activity_only_named', ['name' => $bundles[0]['actor']['name']]) or, with no rows, __('app.activity_only_person'). everyone.href is route('app.activity', collect($query)->except('actor')->all()) — on the board tab too, exactly as Blade. */
  narrowed: { text: string; everyone: ActivityLink } | null;
  /** null when there are bundles. text is trans_choice('app.activity_empty' or 'app.activity_empty_filtered' (kind set), $days, ['count' => $days]). allKinds is null unless kind is set; then label __('app.activity_all_kinds') and href per Blade: on a board tab $spaceUrl . '?' . http_build_query(array_merge($boardQuery, collect($query)->except(['kind','space'])->all(), ['view' => 'activity'])); else route('app.activity', collect($query)->except('kind')->all()). */
  empty: { text: string; allKinds: ActivityLink | null } | null;
  /** Closure. The three selects. */
  filters: ActivityFilters;
  /** Closure. The board's view-switch — null on /activity. `label` is __('app.view'); items from SpaceTabs::CATALOGUE minus app(SpaceTabs::class)->hiddenFor($spaceId). */
  tabs: { label: string; items: ActivityTab[] } | null;
  /** Closure. app.partials.workspace-lens as data: null unless ?workspace= names a workspace the reader is in AND the reader is in several. text is __('app.workspace_lens_narrowed', ['name' => …]); clear is { label: __('app.workspace_lens_clear'), href: '/' . ltrim($request->path(), '/') . '?' . http_build_query($queryWithoutWorkspace + ['workspace' => 'all']) } — the partial's $lensClear (the app.mine RESET branch does not apply here). Always null on a board tab. */
  lensNote: { text: string; clear: ActivityLink } | null;
  /** The board, on its own tab; null on /activity. path is SpacePath::for(id, name). */
  space: { id: number; name: string; path: string } | null;
  labels: ActivityLabels;
}

/** What `ActivityController` hands this view, beyond the wire's own `ActivityProps` (see the file's own docblock for why `chips`/`filters`/`tabs`/`lensNote`/`space` are not among them). */
export interface ActivityViewProps {
  bundles: ActivityBundle[];
  cursor: string | null;
  narrowed: ActivityProps['narrowed'];
  empty: ActivityProps['empty'];
  labels: ActivityLabels;
  /** True while the container is fetching the next page — the "Show more" button is disabled. */
  loading: boolean;
  icon: (glyph: string) => React.ReactNode;
  /** A React destination — the actor, the board chip, "Show everyone", "Everything". */
  onVisit: (href: string) => void;
  /** A Blade destination — a row's subject (task or board). */
  onOpen: (href: string) => void;
  /** "Show more". */
  onMore: () => void;
}

const GLYPH = {
  empty: 'fas fa-wave-square',
} as const;

export function ActivityView(props: ActivityViewProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    root: {
      gap: 14,
    },
    narrowedRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    narrowedText: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      color: tokens.muted,
    },
    emptyCard: {
      alignItems: 'center',
      gap: 10,
      paddingBlock: 48,
      paddingInline: 16,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 12,
    },
    emptyGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 28,
      // ⚠️ ICON-ONLY `<Text>` — pinned to its own fontSize, or the family
      // change shifts the glyph inside its line box.
      lineHeight: 28,
      color: tokens.faint,
    },
    emptyText: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      textAlign: 'center',
      color: tokens.muted,
    },
    listCard: {
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 12,
      overflow: 'hidden',
    },
    divider: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingBlock: 6,
      paddingInline: 16,
      backgroundColor: tokens['surface-2'],
      borderBottomWidth: 1,
      borderBottomColor: tokens.line,
      borderStyle: 'solid',
    },
    dividerLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      // Blade's divider is a block at the body's line-height (1.5 → 18px on a
      // 12px face): 6 + 18 + 6 + the 1px rule = 31, which the block-by-block
      // measurement against the Blade page confirmed; without it the band
      // drew 3px short.
      lineHeight: 18,
      textTransform: 'uppercase',
      letterSpacing: 0.72,
      color: tokens.muted,
    },
    dividerRule: {
      flex: 1,
      height: 1,
      backgroundColor: tokens['line-strong'],
    },
    foot: {
      flexDirection: 'row',
      justifyContent: 'center',
      paddingTop: 4,
      paddingBottom: 8,
    },
  });

  const showEmpty = props.empty !== null && props.bundles.length === 0;

  const narrowed = props.narrowed !== null && (
    <View style={styles.narrowedRow} testID="activity-narrowed">
      <Text style={styles.narrowedText}>{props.narrowed.text}</Text>
      <Button
        tone="ghost"
        label={props.narrowed.everyone.label}
        onPress={() => props.onVisit(props.narrowed!.everyone.href)}
        testID="activity-everyone"
      />
    </View>
  );

  if (showEmpty) {
    const empty = props.empty!;

    return (
      <View style={styles.root} testID="activity-view">
        {narrowed}

        <View style={styles.emptyCard} testID="activity-empty">
          <Text style={styles.emptyGlyph}>{props.icon(GLYPH.empty)}</Text>
          <Text style={styles.emptyText}>{empty.text}</Text>
          {empty.allKinds !== null && (
            <Button
              tone="ghost"
              label={empty.allKinds.label}
              onPress={() => props.onVisit(empty.allKinds!.href)}
              testID="activity-all-kinds"
            />
          )}
        </View>
      </View>
    );
  }

  let previousDayKey: string | null = null;

  return (
    <View style={styles.root} testID="activity-view">
      {narrowed}

      <View style={styles.listCard} testID="activity-list">
        {props.bundles.map((bundle, index) => {
          const showDayHeading = bundle.day.key !== previousDayKey;
          previousDayKey = bundle.day.key;

          return (
            <React.Fragment key={bundle.key}>
              {showDayHeading && <DayHeading label={bundle.day.label} testID={`activity-day-${bundle.day.key}`} />}

              {bundle.newAbove && (
                <View role="separator" style={styles.divider} testID="activity-divider">
                  <Text style={styles.dividerLabel}>{props.labels.newAbove}</Text>
                  <View style={styles.dividerRule} />
                </View>
              )}

              <ActivityRow
                bundle={bundle}
                last={index === props.bundles.length - 1}
                icon={props.icon}
                onVisit={props.onVisit}
                onOpen={props.onOpen}
              />
            </React.Fragment>
          );
        })}
      </View>

      {props.cursor !== null && (
        <View style={styles.foot}>
          <Button
            tone="ghost"
            // ⚠️ THE FULL `.nl-btn` SIZE, NOT `-sm`. Blade drew "Show more" as
            // `.nl-btn.nl-btn-ghost` (39px tall) where the narrowed line's and
            // the empty state's buttons are `.nl-btn-sm`; the measurement
            // against the Blade page found this one 8px short at the default.
            size="md"
            label={props.labels.more}
            onPress={props.onMore}
            disabled={props.loading}
            testID="activity-more"
          />
        </View>
      )}
    </View>
  );
}
