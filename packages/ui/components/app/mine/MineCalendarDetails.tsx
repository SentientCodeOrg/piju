/**
 * The calendar's toolbar tools — the Tier A twin of
 * `resources/views/app/partials/calendar-menu.blade.php`, split in two by
 * the toolbar-popovers plan (`dev-docs/2026-09-26-toolbar-popovers.md`,
 * decision C, step 1):
 *
 * - `MineCalendarModes` — the Year/Month/Week/Days/Agenda choice, now a
 *   segmented control living directly in the toolbar's view-tool slot, not
 *   behind a picker.
 * - `MineCalendarDetails` — the Due date/Labels/Priority/Fields switches (and,
 *   for a workspace admin, "Save for everyone"), a picker of its own now, the
 *   direct twin of `MineBoardDetails.tsx` — reused wholesale for the trigger
 *   chrome, the switch row shape, Escape handling and the coordinator join;
 *   see that file's own docblock for what each of those choices was checked
 *   against.
 *
 * Before this split, one component drew both halves side by side
 * (`.tasks-detail-split`) inside a single panel that fell in the toolbar's
 * own flow. The plan's decision A turns every picker into an anchored
 * popover; the modes half has no toggle to anchor behind, so it moves into
 * the slot as plain links instead of staying inside a panel that would then
 * have nothing to open it.
 *
 * ⚠️ THE TRIGGER'S OWN WORD IS NOW FIXED, LIKE THE BOARD'S — "Details" behind
 * `fas fa-rectangle-list` (`MineBoardDetails.tsx`'s own glyph), not the
 * mode in force. Before the split it read the CURRENT window's own word,
 * because the trigger doubled as the only place that word appeared; now
 * `MineCalendarModes` shows it instead.
 *
 * ⚠️ THE DETAILS PICKER IS OMITTED WHOLESALE ON A YEAR, never drawn empty —
 * unchanged from before the split: a year has no chips for a fact to go on,
 * so the caller does not render this component at all when `choices` is
 * empty (mirroring `calendar-menu.blade.php:157`'s own `@if
 * ($detailChoices !== [])`, now enforced by the caller rather than by an
 * internal early return, since there is no longer a VIEW half to draw
 * regardless).
 *
 * ⚠️ EVERY MODE ROW IS A REAL, ⌘-CLICKABLE `<a href>`, INCLUDING THE CURRENT
 * ONE — `calendar-menu.blade.php:126-134`'s own comment: a window has
 * somewhere to go even when it is already open (`CalendarWindow::switchTo()`
 * answers the SAME mode with the reader's own place in it). Every row
 * therefore crosses through `renderLink`.
 *
 * ⚠️ `dataSet.calendarMode` ON EVERY MODE LINK IS LOAD-BEARING, NOT
 * DECORATIVE — `CalendarHost.tsx`/`AgendaHost.tsx` read it back to POST the
 * new window to `/preferences/calendar` before navigating (`keepalive`),
 * because the mode is otherwise lost the instant the document that carries
 * it unloads.
 *
 * ⚠️ THE TYPES ARE LOCAL, NOT IMPORTED FROM `props.ts` — the same choice
 * `MineBoardDetails.tsx` made, for the same reason (`TierAStaysPortableTest`
 * refuses any `/web/` import from Tier A).
 */

import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from '@piju/ui';

import { useMinePickerGroup } from './MinePickerGroup';
import { useTokens } from '@piju/ui/tokens';

/** A focusable handle — never the DOM type itself, matching `MineBoardDetails.tsx`'s own `FocusHandle`. */
type FocusHandle = { focus: () => void };

export interface MineCalendarModeLinkOptions {
  accessibilityLabel?: string;
  /** The UIkit-style tooltip — mirrors `accessibilityLabel` so a clipped glyph-only row (narrow toolbar) still names itself on hover. */
  title?: string;
  testID?: string;
  /** `true` marks the row Blade draws `aria-current="true"` on — the window already showing. */
  ariaCurrent?: boolean;
  /** `data-calendar-mode="{mode}"` — `CalendarHost.tsx`/`AgendaHost.tsx` read this back; see this file's own top docblock. */
  dataSet?: Record<string, string | number>;
}

/** One entry of the mode row — structurally `CalendarWindow::MODES` order, one per window. */
export interface MineCalendarViewMode {
  mode: 'year' | 'month' | 'week' | 'days' | 'day' | 'schedule';
  /** `app.calendar_year`/`calendar_month`/`calendar_week`/`calendar_days`/`calendar_day` ("Day" for `day`, "Agenda" for `schedule`). */
  label: string;
  /** The full Font Awesome class, e.g. `'fas fa-calendar-days'` — `calendar-menu.blade.php:68-77`'s own table. */
  glyph: string;
  /** `CalendarWindow::switchTo(mode)`'s own answer, already a full href — resolved by the caller, which alone knows `$calendarUrl`. */
  href: string;
}

export interface MineCalendarModesProps {
  /** `chrome.details.windowTitle` (`app.calendar_window`) on the web, `C.window` on desktop — the group's own accessible name. */
  label: string;
  /** Six entries, `CalendarWindow::MODES` order. */
  modes: readonly MineCalendarViewMode[];
  /** `calendar->mode` — which of `modes` is already on screen; absent off the calendar (the tab's dropdown), where none is. */
  currentMode?: MineCalendarViewMode['mode'];
  /** A real, ⌘-clickable anchor — see this file's own top docblock. */
  renderLink: (href: string, content: React.ReactNode, options?: MineCalendarModeLinkOptions) => React.ReactNode;
  /** `(glyph: string) => ReactNode` — this file renders no Font Awesome tag of its own. */
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

/** The calendar tab's Year/Month/Week/Days/Agenda dropdown choices. */
export function MineCalendarModes(props: MineCalendarModesProps): React.ReactElement {
  const tokens = useTokens();
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const styles = StyleSheet.create({
    group: {
      flexDirection: 'column',
      alignItems: 'stretch',
      gap: 2,
      padding: 0,
      borderRadius: 8,
    },
    item: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      padding: 0,
      borderRadius: 6,
    },
    itemCurrent: {
      backgroundColor: tokens['surface-2'],
    },
    glyph: { fontFamily: tokens['font-sans'], fontSize: 12, color: tokens.muted },
    label: { fontFamily: tokens['font-sans'], fontSize: 13, color: tokens.ink, lineHeight: 18 },
  });

  return (
    <View role="group" accessibilityLabel={props.label} dataSet={{ mineCalendarModes: '' }} style={styles.group} testID={props.testID}>
      {props.modes.map((mode) => {
        const current = mode.mode === props.currentMode;

        return (
          <View key={mode.mode} style={[styles.item, current && styles.itemCurrent]} testID={part(`mode-${mode.mode}`)}>
            {props.renderLink(
              mode.href,
              <>
                <Text style={styles.glyph} aria-hidden>
                  {props.icon(mode.glyph)}
                </Text>
                <Text style={styles.label} dataSet={{ pickerLabel: '' }}>
                  {mode.label}
                </Text>
              </>,
              {
                accessibilityLabel: mode.label,
                title: mode.label,
                ariaCurrent: current,
                dataSet: { calendarMode: mode.mode },
                testID: part(`mode-link-${mode.mode}`),
              }
            )}
          </View>
        );
      })}
    </View>
  );
}

/** One entry of the DETAILS switches — structurally `MineBoardDetailsChoice`, restated locally (see this file's own top docblock). */
export interface MineCalendarDetailChoice {
  key: string;
  label: string;
}

/** The "Save for everyone" block — the parts `MineBoardDetailsEveryone` draws, restated locally. */
export interface MineCalendarDetailsEveryone {
  /** The LIVE sentence — updated by the caller after a successful save. */
  sentence: string;
  /** `__('app.save_for_everyone')`. */
  button: string;
  onSave: () => void;
}

export interface MineCalendarDetailsProps {
  /** `chrome.details.label` — now the fixed `__('app.calendar_details')`, "Details", matching the board's own fixed trigger word (decision C). */
  label: string;
  /** `chrome.details.title` — `__('app.calendar_details')`; the panel's own heading. */
  title: string;
  /** `[]` on the year — the caller does not render this component at all then (see this file's own top docblock). */
  choices: readonly MineCalendarDetailChoice[];
  isChecked: (key: string) => boolean;
  onToggle: (key: string) => void;
  /** The trigger's `.is-on` state — "the chosen set differs from the product fallback" (decision D), composed by the caller. */
  isOn: boolean;
  /** `null` unless `canSetDefault` — see `MineBoardDetails.tsx`'s own identical note. */
  everyone: MineCalendarDetailsEveryone | null;
  /** `app.js.close_panel` — the ✕ at the panel's own right edge. */
  closeLabel: string;
  /** `(glyph: string) => ReactNode` — this file renders no Font Awesome tag of its own. */
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

export function MineCalendarDetails(props: MineCalendarDetailsProps): React.ReactElement {
  const tokens = useTokens();
  const group = useMinePickerGroup();
  const [solo, setSolo] = useState(false);
  const [closeHovered, setCloseHovered] = useState(false);
  const [closeFocused, setCloseFocused] = useState(false);
  const closeActive = closeHovered || closeFocused;
  const [everyoneHovered, setEveryoneHovered] = useState(false);
  const open = group ? group.isOpen('tasks-calendar-details') : solo;
  const setOpen = (next: boolean): void => {
    group ? (next ? group.open('tasks-calendar-details') : group.close('tasks-calendar-details')) : setSolo(next);
  };
  const triggerRef = useRef<FocusHandle | null>(null);

  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  function closePanel(): void {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function onEscape(event: { key: string; preventDefault: () => void }): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePanel();
    }
  }

  const styles = StyleSheet.create({
    trigger: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: 8,
    },
    triggerOn: {
      backgroundColor: tokens['accent-tint'],
    },
    triggerHover: {
      backgroundColor: tokens['surface-2'],
    },
    triggerGlyph: { fontFamily: tokens['font-sans'], fontSize: 13, color: tokens.ink },
    triggerLabel: { fontFamily: tokens['font-sans'], fontSize: 13, fontWeight: '600', color: tokens.ink, lineHeight: 18 },
    // The popover's own final shape (decision A): a vertical list, not the
    // old in-flow wrapping row. `position`/width/max-height are CSS's job
    // (step 2); this file owns only the look — surface, border, radii,
    // padding — and the F5 direct-child reset below.
    panel: {
      flexDirection: 'column',
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 10,
      paddingVertical: 8,
      paddingHorizontal: 12,
      gap: 4,
    },
    // F5 — every direct panel child is `flexBasis: 'auto', flexGrow: 0,
    // flexShrink: 0`, so a `max-height`/`overflow-y` CSS rule (step 2) can
    // scroll the list without any row itself shrinking.
    head: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBottom: 4,
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      fontWeight: '700',
      color: tokens.muted,
      textTransform: 'uppercase',
      lineHeight: 16,
    },
    close: {
      alignItems: 'center',
      justifyContent: 'center',
      width: 24,
      height: 24,
      marginTop: -3.2,
      marginRight: -4,
      marginBottom: -3.2,
      borderRadius: 6,
      backgroundColor: 'transparent',
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      color: tokens.faint,
    },
    closeHover: {
      backgroundColor: tokens['surface-2'],
      color: tokens.ink,
    },
    closeGlyph: { fontFamily: tokens['font-sans'], fontSize: 13.12, color: tokens.faint },
    closeGlyphHover: { color: tokens.ink },
    choiceRow: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingVertical: 4.48,
    },
    choiceLabel: { fontFamily: tokens['font-sans'], fontSize: 13, color: tokens.ink, lineHeight: 18 },
    everyoneGroup: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
    },
    rule: {
      height: 1,
      backgroundColor: tokens.line,
      marginVertical: 8,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
      lineHeight: 16,
      marginBottom: 6,
    },
    everyoneButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'flex-start',
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    everyoneButtonHover: {
      borderColor: tokens.faint,
    },
    everyoneGlyph: { fontFamily: tokens['font-sans'], fontSize: 12, color: tokens.ink },
    everyoneLabel: { fontFamily: tokens['font-sans'], fontSize: 12, fontWeight: '600', color: tokens.ink, lineHeight: 16 },
  });

  return (
    <>
      <Pressable
        ref={(node) => {
          triggerRef.current = node;
          group?.register('tasks-calendar-details', node);
        }}
        onPress={(): void => setOpen(!open)}
        onKeyDown={onEscape}
        accessibilityLabel={props.label}
        title={props.label}
        aria-haspopup="true"
        accessibilityState={{ expanded: open }}
        style={(state) => [styles.trigger, props.isOn && styles.triggerOn, state.hovered && styles.triggerHover]}
        testID={part('trigger')}
        id="tasks-calendar-details"
        dataSet={{ pickerToggle: 'tasks-calendar-details' }}
      >
        <Text style={styles.triggerGlyph} aria-hidden>
          {props.icon('fas fa-rectangle-list')}
        </Text>
        <Text style={styles.triggerLabel} dataSet={{ pickerLabel: '' }}>
          {props.label}
        </Text>
      </Pressable>

      {open && (
        <View style={styles.panel} testID={part('panel')} dataSet={{ pickerPanel: 'tasks-calendar-details' }}>
          <View style={styles.head}>
            <Text style={styles.title}>{props.title}</Text>
            <Pressable
              accessibilityLabel={props.closeLabel}
              title={props.closeLabel}
              onPress={closePanel}
              onKeyDown={onEscape}
              onHoverIn={() => setCloseHovered(true)}
              onHoverOut={() => setCloseHovered(false)}
              onFocus={() => setCloseFocused(true)}
              onBlur={() => setCloseFocused(false)}
              style={[styles.close, closeActive && styles.closeHover]}
              testID={part('close')}
            >
              <Text style={[styles.closeGlyph, closeActive && styles.closeGlyphHover]} aria-hidden>
                {props.icon('fas fa-xmark')}
              </Text>
            </Pressable>
          </View>

          {props.choices.map((choice) => (
            // `data-detail` sits on the ROW, not the `Switch` — `SwitchProps`
            // carries no `dataSet` at all. See `MineBoardDetails.tsx`'s own
            // identical note.
            <View style={styles.choiceRow} key={choice.key} dataSet={{ detail: choice.key }}>
              <Pressable
                onPress={(): void => props.onToggle(choice.key)}
                onKeyDown={onEscape}
                accessibilityLabel={choice.label}
                testID={part(`choice-${choice.key}`)}
              >
                <Text style={styles.choiceLabel}>{choice.label}</Text>
              </Pressable>

              <Switch
                value={props.isChecked(choice.key)}
                onValueChange={(): void => props.onToggle(choice.key)}
                accessibilityLabel={choice.label}
                trackColor={{ false: tokens['line-strong'], true: tokens.accent }}
                activeThumbColor={tokens.surface}
                thumbColor={tokens.surface}
                testID={part(`switch-${choice.key}`)}
              />
            </View>
          ))}

          {props.everyone !== null && (
            <View style={styles.everyoneGroup} testID={part('everyone')}>
              <View style={styles.rule} />
              <Text style={styles.hint} id="tasks-calendar-everyone-hint">
                {props.everyone.sentence}
              </Text>
              <Pressable
                style={[styles.everyoneButton, everyoneHovered && styles.everyoneButtonHover]}
                onPress={props.everyone.onSave}
                onKeyDown={onEscape}
                onHoverIn={() => setEveryoneHovered(true)}
                onHoverOut={() => setEveryoneHovered(false)}
                testID={part('everyone-save')}
                id="tasks-calendar-everyone"
              >
                <Text style={styles.everyoneGlyph} aria-hidden>
                  {props.icon('fas fa-users')}
                </Text>
                <Text style={styles.everyoneLabel}>{props.everyone.button}</Text>
              </Pressable>
            </View>
          )}
        </View>
      )}
    </>
  );
}
