/**
 * `/plan`'s own all-day band row — the Tier A twin of `agenda.blade.php:
 * 168-241`'s planner branch. NOT a wrapper around `ui/app/mine/
 * MineAgendaBand.tsx` and not a caller that hands it a pre-capped array
 * either — the coordinator's own correction: the cap needs a "+N more" FOLD
 * (the rest chips still exist, revealed by a toggle), which
 * `MineAgendaBand.tsx` has no concept of at all (it draws `column.chips`
 * flat, nothing held back). Building a second component was the only way to
 * add that fold without touching a file batch 13c does not own.
 *
 * ⚠️ THE FILTER, THE SORT AND THE CAP ARE ALL SERVER-SIDE NOW, AND THIS FILE
 * DOES NONE OF THEM — the coordinator's second correction, after
 * `PlannerController::allDayBand()` landed (13a's file, owned by the
 * coordinator once 13a finished). `shown`/`rest`/`moreLabel`/`lessLabel`
 * below are `page.band.*`, read verbatim off the wire by `ClockHost.tsx` —
 * this component trusts them as given and re-derives nothing from
 * `agenda.allDay`, which stays the FULL, unfiltered set (`/mine` reads the
 * same key for its own, uncapped band). An earlier draft of this file
 * computed the filter/sort/cap in TypeScript (`planClockBand.ts`); it was
 * deleted rather than left unreachable once the server took over — a second
 * copy of a rule is the thing that drifts.
 *
 * ⚠️ ONE COLUMN, NOT N. `/plan` draws exactly one day, so this file skips
 * `MineAgendaBand.tsx`'s own `columns` array entirely and takes `shown`/
 * `rest` directly — there is no second caller today that would need more
 * than one.
 *
 * ⚠️ `MineCalendarChip` ITSELF IS REUSED, UNCHANGED — only the band-shaped
 * wrapper around it (the fold, the toggle) is new. A chip drawn here is
 * pixel-for-pixel the same chip `MineAgendaBand.tsx` draws for `/mine`, down
 * to `offerRowMenu`/`agendaWhen` — see that file's own `renderChip()`,
 * mirrored below field for field.
 *
 * ⚠️ NO `+` AND NO EMPTY-DAY SENTENCE. Both are `MineAgendaBand.tsx`'s own,
 * and neither applies here: `agenda.blade.php:268` gates the `+` on `!
 * $planner` outright ("the one control on this partial that has to go"), and
 * the planner's own empty-day sentence lives BELOW the whole clock
 * (`:310-312`, `dayEmptyText` on `ClockHost.tsx`), never inside this band —
 * see that partial's own comment: "on the planner it holds neither of those
 * ... so an empty one is a permanent 3.2rem strip saying nothing."
 *
 * ⚠️ THE FOLD NEVER UNMOUNTS THE REST CHIPS — `MineBoardHint.tsx`'s own
 * `id`/`display:none` idiom (`ui/app/mine/MineBoardHint.tsx:181`), not
 * conditional rendering. `aria-controls` needs a real, always-present id to
 * point at; a `{expanded && <View>}` would leave it dangling half the time.
 *
 * ⚠️ `showLabel`/`hideLabel` ARE `page.band.moreLabel`/`.lessLabel`, PASSED
 * THROUGH VERBATIM — never `PijuT`/`tChoice()`. `app.plan_allday_more`/
 * `app.plan_allday_less` are TOP-LEVEL `lang/{locale}/app.php` keys (the
 * `js` group does not begin until much further down that file), so a Tier A
 * or Tier B read through the browser translator would get the key back as
 * its own text. `PlannerController::allDayBand()` resolves both server-side
 * — `moreLabel` through `trans_choice()`, plural form included — and this
 * component never calls a translator at all, matching this directory's
 * standing rule.
 */

import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { MineCalendarChip, type MineCalendarChipShape, type MineCalendarChipVocabulary } from '@piju/ui/components/app/mine/MineCalendarChip';

export interface PlanClockAllDayBandProps {
  /** `app.all_day` — drawn once, left of the one column. */
  allDayLabel: string;
  /** `Y-m-d` — the day this band is on, folded into the rest container's own id so two instances on one page (there is only ever one on `/plan` today) cannot collide. */
  dayKey: string;
  /** `page.band.shown`, resolved through `resolveMineCalendarChip()` by `ClockHost.tsx` — the server's own cap, never re-derived here. */
  shown: MineCalendarChipShape[];
  /** `page.band.rest`, likewise resolved. Empty draws no toggle at all. */
  rest: MineCalendarChipShape[];
  expanded: boolean;
  onToggleExpanded: () => void;
  /** `page.band.moreLabel`, verbatim — e.g. "+3 more". Read only when `rest.length > 0`. See this file's own top docblock on why this is never a `t()`/`tChoice()` call. */
  showLabel: string;
  /** `page.band.lessLabel`, verbatim. */
  hideLabel: string;
  vocabulary: MineCalendarChipVocabulary;
  /**
   * `24h` or `12h` (plan D9/D10), forwarded straight to `MineCalendarChip`.
   * Defaults to `24h`, which reproduces every existing caller's output
   * unchanged.
   */
  clock?: '24h' | '12h';
  icon: (glyph: string) => React.ReactNode;
  isPending?: (taskId: number) => boolean;
  /** Never actually reached today — every chip left after the filter is `'gcal'`/`'ics'`, never `'task'` — kept so this file does not have to assume that invariant holds forever. */
  onOpenTask?: (id: number) => void;
  onOpenEvent?: (eventId: string) => void;
  onRowMenu: (chip: MineCalendarChipShape) => void;
  /** Pixels the gutter draws as — `MineAgendaBand.tsx`/`MineAgendaGrid.tsx`'s own `gutterPx`, same default. */
  gutterPx?: number;
  testID?: string;
}

export function PlanClockAllDayBand(props: PlanClockAllDayBandProps): React.ReactElement {
  const tokens = useTokens();
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);
  const gutterPx = props.gutterPx ?? 62;
  const restId = `tasks-plan-allday-rest-${props.dayKey}`;
  const hasRest = props.rest.length > 0;
  const toggleLabel = props.expanded ? props.hideLabel : props.showLabel;

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'stretch',
    },
    gutter: {
      flexBasis: gutterPx,
      flexGrow: 0,
      flexShrink: 0,
      paddingTop: 7.2,
      paddingRight: 9.6,
      textAlign: 'right',
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 11.2,
      fontWeight: '700',
      color: tokens.faint,
    },
    slot: {
      position: 'relative',
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      paddingTop: 8,
      paddingRight: 3.2,
      paddingBottom: 9.6,
      paddingLeft: 3.2,
    },
    listArea: {
      maxHeight: 192,
    },
    listGrow: {
      flexGrow: 1,
    },
    listContent: {
      flexGrow: 1,
      minHeight: 51.2,
      gap: 4.8,
    },
    restList: {
      gap: 4.8,
      marginTop: 4.8,
    },
    restHidden: {
      display: 'none',
    },
    moreButton: {
      marginTop: 4.8,
      alignSelf: 'flex-start',
      paddingVertical: 3.2,
      paddingHorizontal: 8,
      borderRadius: 6,
      backgroundColor: tokens['surface-2'],
    },
    moreButtonHover: {
      backgroundColor: tokens['accent-tint'],
    },
    moreLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 17.28,
      fontWeight: '700',
      color: tokens['ink-soft'],
    },
  });

  function renderChip(chip: MineCalendarChipShape, index: number): React.ReactElement {
    const onOpen: (() => void) | undefined =
      chip.taskId !== null
        ? () => props.onOpenTask?.(chip.taskId as number)
        : chip.kind === 'gcal' && chip.eventId !== null
          ? () => props.onOpenEvent?.(chip.eventId as string)
          : undefined;

    const key = chip.taskId ?? chip.eventId ?? chip.blockId ?? index;

    return (
      <MineCalendarChip
        key={key}
        chip={chip}
        offerRowMenu
        pending={chip.taskId !== null && props.isPending?.(chip.taskId) === true}
        vocabulary={props.vocabulary}
        clock={props.clock}
        icon={props.icon}
        onOpen={onOpen}
        onRowMenu={() => props.onRowMenu(chip)}
        agendaWhen
        testID={part(`chip-${key}`)}
      />
    );
  }

  return (
    <View style={styles.row} dataSet={{ planClockAllDay: props.dayKey }} testID={props.testID}>
      <Text style={styles.gutter} testID={part('gutter')}>
        {props.allDayLabel}
      </Text>

      <View style={styles.slot} dataSet={{ planClockAllDaySlot: props.dayKey }} testID={part('slot')}>
        <ScrollView style={styles.listArea} contentContainerStyle={styles.listGrow} testID={part('list')}>
          <View style={styles.listContent} dataSet={{ planClockAllDayZone: props.dayKey }} testID={part('zone')}>
            {props.shown.map((chip, index) => renderChip(chip, index))}
          </View>
        </ScrollView>

        {hasRest && (
          <>
            {/* ⚠️ ALWAYS RENDERED — `MineBoardHint.tsx`'s own id/display:none
                idiom. `aria-controls` below needs a real, standing id. */}
            <View
              id={restId}
              style={[styles.restList, !props.expanded && styles.restHidden]}
              dataSet={{ planClockAllDayRest: props.dayKey }}
              testID={part('rest')}
            >
              {props.rest.map((chip, index) => renderChip(chip, props.shown.length + index))}
            </View>

            <Pressable
              role="button"
              accessibilityState={{ expanded: props.expanded }}
              aria-controls={restId}
              accessibilityLabel={toggleLabel}
              title={toggleLabel}
              onPress={props.onToggleExpanded}
              dataSet={{
                planClockAllDayMore: props.dayKey,
                showLabel: props.showLabel,
                hideLabel: props.hideLabel,
              }}
              style={(state) => [styles.moreButton, state.hovered && styles.moreButtonHover]}
              testID={part('more')}
            >
              <Text style={styles.moreLabel} dataSet={{ planClockAllDayMoreLabel: '' }} testID={part('more-label')}>
                {toggleLabel}
              </Text>
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}
