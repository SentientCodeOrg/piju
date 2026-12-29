/**
 * The board's "a card can be dragged" disclosure — the Tier A twin of
 * `board-hint.blade.php` rendering `hint.blade.php:46-71` with `inline: true`
 * (`board-hint.blade.php:42`). The board's own hint is ALWAYS the inline
 * shape — it lives in the toolbar, never as a strip of its own above the
 * columns (`board-hint.blade.php:12-19`'s own account of that strip being
 * removed) — so this file draws that ONE variant rather than modelling both
 * of `hint.blade.php`'s.
 *
 * ⚠️ NOTHING NEW ON THIS PAGE UNTIL NOW (L13/L21, stage 3 findings).
 * `MineScreen::chrome()`'s ninth key builds `boardChrome.hint`, `props.ts`
 * types it, `MineChromeContractTest` asserts it server-side — and nothing
 * drew it: `?view=board` under section grouping answered a real `{text,
 * show, hide}` object and `document.querySelector('[data-hint-toggle]')`
 * was `null` on the rendered page. This file, plus F2 mounting it, is the
 * fix.
 *
 * ⚠️ PROPS AND CALLBACKS ONLY — NO GATING, NO TRANSPORT.
 * `board-hint.blade.php:35-38`'s four-part condition (`$view === 'board' &&
 * $canEdit && (!isset($sort) || $sort->isManual()) && $grouping->
 * isSection()`) decides whether `chrome.hint` arrives non-null AT ALL
 * (`props.ts`'s own `MineBoardHint` docblock: "`null` unless ALL FOUR… of
 * `board-hint.blade.php:35-44` hold"), so MOUNTING this component already
 * is the gate. The caller (batch F2's `BoardHost.tsx`) renders it only
 * while `chrome.hint !== null` and passes the three strings straight off
 * that object; this file asks no question of its own about `$sort`/
 * `$grouping`/`$canEdit`.
 *
 * ⚠️ OPEN/CLOSED IS LOCAL STATE, NOT A PROP — `hint.blade.php`'s own words:
 * "NOTHING IS REMEMBERED. Every load starts folded… a hint that came back
 * open on every page is the paragraph this partial was written to put
 * away." No other part of this screen needs to know whether the sentence is
 * showing right now, so there is nothing to lift this state up TO — matching
 * `MineBoardColumn.tsx`'s own hover/tools-focused booleans, which stay
 * local for the identical reason.
 *
 * ⚠️ BOTH LABELS RIDE ON THE BUTTON AS `data-hint-show`/`data-hint-hide`
 * EVEN THOUGH THIS FILE NEVER READS THEM BACK. `hint.blade.php:59-62`'s own
 * reason for the attributes — "the words are swapped by a script that finds
 * them by attribute rather than by comparing the text it is currently
 * showing" — does not apply to a component holding its own `open` state and
 * computing `aria-label`/`title` directly from it. They are written anyway
 * because the stage 3 fix contract names them as part of the DOM shape this
 * control must carry, `data-hint-show`/`data-hint-hide` included; a reader
 * (or a test) comparing this element against Blade's own vocabulary finds
 * both strings on it either way.
 *
 * ⚠️ `id="tasks-hint-board"` IS A REAL DOM `id`, NOT A `dataSet` ENTRY.
 * `aria-controls` has to resolve to one — `hint.blade.php:50,64` use a real
 * `id`/`aria-controls` pair, never an attribute selector, and `ViewProps`'
 * own `id` (not `dataSet`) is the route to it.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface MineBoardHintProps {
  /** `chrome.hint.text` — `__('app.board_drag_hint')`, already resolved; this file calls no translator. */
  text: string;
  /** `chrome.hint.show` — `__('app.hint_show')`. The CLOSED state's `aria-label`/`title`, and (unconditionally, whatever state this is in) `data-hint-show`. */
  show: string;
  /** `chrome.hint.hide` — `__('app.hint_hide')`. The OPEN state's `aria-label`/`title`, and (unconditionally) `data-hint-hide`. */
  hide: string;
  icon: (glyph: string) => React.ReactNode;
  /**
   * `hint.blade.php`'s own `$name`, which both the DOM `id` and
   * `data-hint-toggle` are built from. `'board'` when absent, which is what
   * every existing caller means.
   *
   * ⚠️ THE CALENDAR PASSES ITS MODE, AND BLADE ALREADY DID: `calendar.blade.php:148-151`
   * sends `'calendar-' . $calendar->mode`, so the month's hint is
   * `tasks-hint-calendar-month` and the week's is its own. Reusing the board's
   * literal name here was harmless only because a board and a calendar never
   * mount together — and `aria-controls` pointing at an id that says "board"
   * on a page with no board is the kind of thing that stops being harmless the
   * moment somebody reuses this component a third time.
   */
  name?: string;
  testID?: string;
}

const GLYPH = {
  drag: 'fas fa-up-down-left-right',
  question: 'fas fa-circle-question',
};

/** `hint.blade.php:50,64`'s own `tasks-hint-{{ $name }}`. */
function hintId(name: string): string {
  return `tasks-hint-${name}`;
}

export function MineBoardHint(props: MineBoardHintProps): React.ReactElement {
  const name = props.name ?? 'board';
  const domId = hintId(name);
  const tokens = useTokens();
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  // "Every load starts folded" — see this file's own top docblock.
  const [open, setOpen] = useState(false);

  const styles = StyleSheet.create({
    // `.tasks-hint` (app.css:10328-10333) folded together with
    // `.tasks-hint--inline` (app.css:10401-10415) — this file draws only
    // the merged INLINE shape; see this file's own top docblock on why the
    // block-level variant (a strip of its own above the columns) has no
    // route here at all.
    hint: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 9.6,
      marginLeft: 'auto',
      minWidth: 0,
    },
    // `.tasks-hint-text` (app.css:10338-10346). A `View`, not a `Text` —
    // `id`/`flexDirection`/`gap` are all `ViewProps`, and a `Text` would lay
    // its two children out as an inline run rather than side by side on
    // native (`MineCard.tsx`'s own top docblock records the identical
    // constraint for the field/chip tooltips).
    text: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
    },
    textHidden: {
      display: 'none',
    },
    textGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 17.47,
      color: tokens.faint,
    },
    textLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 17.47,
      color: tokens.muted,
    },
    // `.tasks-hint-toggle` (app.css:10354-10366) plus its `:hover`/
    // `[aria-expanded="true"]` pair (app.css:10369-10372) — folded into one
    // `toggleActive` style applied on either condition.
    toggle: {
      flexShrink: 0,
      width: 22.4,
      height: 22.4,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 999,
    },
    toggleActive: {
      backgroundColor: tokens['surface-2'],
    },
    toggleGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 18.37,
      color: tokens.faint,
    },
    toggleGlyphActive: {
      color: tokens.muted,
    },
  });

  return (
    /* ⚠️ `data-mine-board-hint` ON THE ROOT, so the stylesheet can give it its
       own place in the toolbar. Blade's twin is
       `.tasks-toolbar > .tasks-hint { order: 8; }` (`app.css:8779`) — last in
       the row, after the search box. It matters here only while the
       Board-details panel is OPEN: `app.css` collapses the view-tool slot to
       `display: contents` at that moment (mirroring `app.css:8566`), so this
       hint stops being carried by the slot's own `order: 2` and becomes a flex
       item of the toolbar in its own right. Without a place of its own it
       drifts to the front of the row for exactly as long as the panel is open.
       Tier A cannot carry a class, hence the attribute. */
    <View style={styles.hint} dataSet={{ mineBoardHint: '' }} testID={props.testID}>
      {/* ⚠️ BEFORE THE BUTTON IN THE MARKUP — `hint.blade.php:47-49`: "A
          screen reader meets the answer where the question was asked." */}
      <View id={domId} style={[styles.text, !open && styles.textHidden]} testID={part('text')}>
        <Text style={styles.textGlyph} aria-hidden>
          {props.icon(GLYPH.drag)}
        </Text>
        <Text style={styles.textLabel}>{props.text}</Text>
      </View>

      <Pressable
        role="button"
        accessibilityState={{ expanded: open }}
        aria-controls={domId}
        accessibilityLabel={open ? props.hide : props.show}
        title={open ? props.hide : props.show}
        onPress={() => setOpen((was) => !was)}
        dataSet={{ hintToggle: name, hintShow: props.show, hintHide: props.hide }}
        style={(state) => [styles.toggle, (open || state.hovered) && styles.toggleActive]}
        testID={part('toggle')}
      >
        <Text style={[styles.toggleGlyph, open && styles.toggleGlyphActive]}>{props.icon(GLYPH.question)}</Text>
      </Pressable>
    </View>
  );
}
