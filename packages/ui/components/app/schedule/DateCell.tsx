/**
 * A date, said the way a person says it, that becomes a picker when pressed —
 * the React reading of `resources/views/app/partials/date-field.blade.php`.
 *
 * ⚠️ THE WORDS ARE THE CONTROL. A native date input renders in the browser's
 * own format and no stylesheet reaches inside it, so every screen here used to
 * show "22/08/2026" in a box with "Saturday" printed underneath — twice the
 * height, saying the same thing twice. The partial keeps a hidden `<input
 * type="date">` for `date-field.js`'s own inline save path; this file draws
 * none, because nothing in the React tree saves through that path.
 *
 * ⚠️ IT HOLDS NOTHING, AND `is-overdue`/`is-empty` ARE STYLE BRANCHES. There is
 * no `classList.toggle` and no `relabel()` here, because a re-render IS the
 * relabel. `said` arrives finished — `DueLabel::forDate()` on the first paint
 * and `TasksDueLabel.label()` after an edit, which is the same
 * two-implementations-one-vocabulary bargain `date-field.blade.php` already
 * struck with `date-field.js` and `tests/js/tasks-due-label.test.mjs` already
 * pins.
 *
 * ⚠️ THE CELL WEARS `data-date-cell`, AND NEVER `data-date` OR
 * `data-date-open`. `date-field.js` bound `[data-date-open]` on the DOCUMENT
 * with no class gate at all (`:239-251`) — round 6 (2026-09-18) deleted the
 * file, so those lines are history — and while it stood, `web/drawer.ts`
 * imported it on the first row press. A React cell wearing the old spelling
 * would have had `edit(box, true)` run over it the moment the drawer's
 * chunk had ever loaded, which was two controls fighting over one date.
 *
 * ⚠️ THE ✕ DOES NOT OPEN THE DRAWER, AND THE THING THAT STOPS IT IS
 * REACT-NATIVE-WEB'S OWN PRESS RESPONDER. `date-field.js:229` said why the
 * vanilla ✕ called `stopPropagation()` in one line — before round 6
 * (2026-09-18) deleted that file too — *"the row is opened by a
 * click on itself, and this is a click inside the row"* — and `@piju/ui`'s
 * `onPress` is zero-argument, so no caller can reach the event to stop it.
 * RELIED ON: `usePressEvents/PressResponder.js`'s `onClick` calls
 * `event.stopPropagation()` on every press of an enabled `Pressable`, before
 * `onPress` and regardless of whether one was given — so the click never
 * reached `task-drawer.js`'s document-level opener, and reaches no
 * document-level opener now that round 5 has deleted that file. Checked
 * against the
 * installed copy rather than assumed, and it is on the browser-QA list
 * (§16.12) because §9.4 records this same library behaviour cutting the other
 * way for the approvals card's ✕.
 *
 * ⚠️ TWO THINGS IN THE PARTIAL ARE NOT REPRODUCED, AND BOTH ARE HOVER.
 * `.tasks-date-plus` is `visibility: hidden` until `.tasks-row:hover`, and
 * `.tasks-date-clear` is `opacity: 0` until `.tasks-date:hover` or
 * `:focus-within`. `@piju/ui` has no `:hover` pseudo-selector and its `Style`
 * refuses `visibility` outright ("render it or do not"), so both are simply
 * drawn — a permanent, discoverable affordance rather than Blade's
 * reveal-on-proximity one. `SpaceCard.tsx`'s revoke ✕ made exactly this trade
 * on page 5 and recorded it the same way. The cell wears `data-date-cell` and
 * the plus wears `data-date-plus`, so one stylesheet rule could still gate them
 * without this file changing.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

/**
 * The row's own `due`, narrowed to the arm that is a CONTROL.
 *
 * ⚠️ A CELL THE READER MAY NOT EDIT IS NOT DRAWN BY THIS FILE AT ALL. The
 * server answers `kind: 'chip'` for approvals, blocked and every row the reader
 * cannot reschedule, and the row draws `DateChip` for it — a greyed button
 * would say "you could change this, but not now", which is not what a viewer's
 * rights mean (`schedule-picker.blade.php:43-46`'s two twins, said once). The
 * type below is what makes that impossible to get wrong here.
 */
export interface DateCellValue {
  kind: 'edit';
  /** `Y-m-d`, or null when nobody has said a day. */
  value: string | null;
  /** `DueLabel::forDate()` — finished words, never a date to be formatted. */
  said: string;
  /**
   * What the cell DRAWS when that is not the day's word — Home's "Today" group
   * shows the due time, or '' (the empty glyph) so "Today" is not said twice.
   * `said` stays the tooltip and the spoken name.
   */
  shown?: string;
  /** Late, and only late: a finished task with a past date is finished, not owed. */
  overdue: boolean;
  /** How late, said in words ("20 days late") — carried into the tooltip and the accessible name instead of a second red pill. */
  late?: string;
}

export interface DateCellProps {
  due: DateCellValue;
  labels: {
    /** `app.due` — the field's name AND the empty cell's invitation. */
    due: string;
    /** `app.clear_date` — the ✕'s name and its tooltip. */
    clearDate: string;
  };
  /**
   * ⚠️ A TIER A COMPONENT KNOWS WHAT AN ICON IS ON NO PLATFORM (TrashRow's
   * rule) — the outline calendar the empty cell shows in place of an em dash.
   */
  emptyGlyph: React.ReactNode;
  /** The badge that says an empty cell can be filled in. See this file's docblock. */
  plusGlyph: React.ReactNode;
  /** The ✕. */
  clearGlyph: React.ReactNode;
  /**
   * ⚠️ NO COORDINATES. The props contract sketched `onOpen(at: {x, y})`, but
   * nothing portable can tell a Tier A component where it sits on a viewport —
   * `onLayout` measures against the parent and fires on resize, not on a press,
   * and the panel has to be placed at press time because the page may have
   * scrolled since. The host wraps this cell and measures its own box for
   * `panelSpot()`, which is where the anchor already lives.
   */
  onOpen: () => void;
  onClear: () => void;
  testID?: string;
}

export function DateCell(props: DateCellProps): React.ReactElement {
  const tokens = useTokens();
  const empty = props.due.value === null;
  // ⚠️ A DATED CELL WITH NOTHING TO SAY draws the empty glyph (no plus: it has a date).
  const bare = !empty && props.due.shown === '';
  const [clearHovered, setClearHovered] = useState(false);

  const styles = StyleSheet.create({
    // `.tasks-date` — `gap: .2rem`, and a floor of zero so the cell can be kept
    // inside its column.
    cell: { flexDirection: 'row', alignItems: 'center', gap: 3.2, maxWidth: '100%', minWidth: 0 },
    // `.tasks-date-label` — `.78rem`, `padding: .1rem .3rem`, pulled back left
    // by its own padding so the words still start on the column's edge, and
    // underlined like the drawer's due chip, which is the same control one
    // screen along.
    label: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 1.6,
      minWidth: 0,
      paddingVertical: 1.6,
      paddingHorizontal: 4.8,
      marginLeft: -4.8,
      borderBottomWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    said: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.ink,
    },
    saidOverdue: { color: tokens.brick, fontWeight: 700 },
    // `.tasks-date.is-empty .tasks-date-label` — `.95rem`, and the glyph is
    // what the cell says instead of a word.
    saidEmpty: { fontSize: 15.2, lineHeight: 22.8, color: tokens.faint },
    // `.tasks-date-plus` — `.5rem`, accent.
    plus: { fontFamily: tokens['font-sans'], fontSize: 8, lineHeight: 12, color: tokens.accent },
    // `.tasks-date-clear` — 1.05rem round, `.6rem` glyph.
    clear: {
      width: 16.8,
      height: 16.8,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8.4,
    },
    // `.tasks-date-clear:hover` (`app.css:6945`) — separate from the
    // opacity reveal this file's own docblock already traded for a permanent
    // affordance: THAT rule only gates visibility, this one recolours the
    // button once it is visible, and nothing here disclosed dropping it.
    clearHovered: { backgroundColor: tokens['brick-tint'] },
    clearGlyph: { fontFamily: tokens['font-sans'], fontSize: 9.6, lineHeight: 14, color: tokens.faint },
    clearGlyphHovered: { color: tokens.brick },
  });

  const at = props.testID ?? 'date-cell';

  return (
    <View style={styles.cell} dataSet={{ dateCell: '' }} testID={at}>
      <Pressable
        role="button"
        // ⚠️ THE ACCESSIBLE NAME IS THE FIELD'S OWN, FILLED OR NOT — and on
        // Home the invitation and the field's name are the same string, which
        // is why `home-task-row.blade.php` passes `app.due` as both `label` and
        // `addLabel`. The TITLE is the pair the other way round: the exact day
        // is the evidence behind the word, and an empty cell has no evidence,
        // so it offers the invitation instead.
        accessibilityLabel={props.due.late && props.due.value ? `${props.labels.due}, ${props.due.late}` : props.due.shown !== undefined ? `${props.labels.due}, ${props.due.said}${props.due.shown === '' ? '' : ` ${props.due.shown}`}` : props.labels.due}
        title={props.due.late && props.due.value ? `${props.due.value}, ${props.due.late}` : props.due.shown !== undefined ? (props.due.value ?? props.due.said) : (props.due.value ?? props.labels.due)}
        onPress={props.onOpen}
        style={styles.label}
        testID={`${at}-open`}
      >
        {empty || bare ? (
          <>
            <Text style={[styles.said, styles.saidEmpty]} aria-hidden>
              {props.emptyGlyph}
            </Text>
            {empty && (
              <Text style={styles.plus} aria-hidden dataSet={{ datePlus: '' }}>
                {props.plusGlyph}
              </Text>
            )}
          </>
        ) : (
          <Text
            style={[styles.said, props.due.overdue && styles.saidOverdue]}
            numberOfLines={1}
            testID={`${at}-said`}
          >
            {props.due.shown ?? props.due.said}
          </Text>
        )}
      </Pressable>

      {/* Clearing a date is a thing readers do constantly and a picker's own
          way of doing it is browser-specific and hidden. Drawn only when there
          is something to clear — the partial's `hidden` attribute, said in the
          one way React says it. */}
      {!empty && (
        <Pressable
          role="button"
          accessibilityLabel={props.labels.clearDate}
          onPress={props.onClear}
          // ⚠️ THE HOOK `app.css` GATES THIS ON, AND THE SPELLING IS NOT
          // `data-date-clear`. `.tasks-date-clear` is `opacity: 0` until its
          // row is hovered or something inside it has focus (app.css:6542) and
          // a Tier A control wears no class, so the rule needs a mark — but
          // `date-field.js:216` delegated a click on `[data-date-clear]`
          // (round 6, 2026-09-18, deleted the file; the line is history) and
          // this file's own first test refuses that spelling for exactly that
          // reason. `dateOff` follows the naming the quick links already use
          // for the same job (`data-link-hide` / `.tasks-home-jump-off`).
          // ⚠️ AND THE PRODUCT'S TOOLTIP (`data-tip`), NOT `title` — the partial's own
          // `uk-tooltip="{{ __('app.clear_date') }}"` beside its `aria-label`
          // (`date-field.blade.php:78-83`). The button ABOVE this one keeps
          // its native `title` deliberately: `:59` is `title="{{ $dateValue
          // !== '' ? $dateValue : $dateAdd }}"`, the day itself rather than a
          // control's name. Two hooks in one `dataSet` because there is one
          // prop for both — see `primitives.tsx:99-125`.
          dataSet={{ dateOff: '', tip: props.labels.clearDate }}
          onHoverIn={() => setClearHovered(true)}
          onHoverOut={() => setClearHovered(false)}
          style={[styles.clear, clearHovered && styles.clearHovered]}
          testID={`${at}-clear`}
        >
          <Text style={[styles.clearGlyph, clearHovered && styles.clearGlyphHovered]} aria-hidden>
            {props.clearGlyph}
          </Text>
        </Pressable>
      )}
    </View>
  );
}
