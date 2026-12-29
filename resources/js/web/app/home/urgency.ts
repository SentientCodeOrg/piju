/**
 * The shapes of the front page's masthead, as `HomeScreen::masthead()` sends them.
 *
 * ⚠️ THE OPTIMISTIC COUNT ARITHMETIC WENT WITH THE CHIPS. Nothing
 * called it, and the day sheet's headline is re-asked from the server after every
 * act (`AFTER_SHIFT`), so a count moved here would only have been a second answer.
 */

/** The overdue/today chips the app bar draws, as `HomeScreen::masthead()` sends them. */
export interface MastheadQuickAddButton {
  glyph: string;
  label: string;
  tooltip: string;
}

export interface HomeMastheadShape {
  /** `href`, when sent, makes the chip a link to the list it counts; the desktop sends none. */
  overdue: { count: number; word: string; late: boolean; href?: string };
  today: { count: number; word: string; shown: boolean; href?: string };
  done: { text: string } | null;
  /** "Clear for today" — drawn in place of the two chips while both counts are nought. */
  clear?: string;
  /** One deterministic line above the lists; null when there is nothing to say. */
  summary?: string | null;
  quickAdd: { add: MastheadQuickAddButton; aiAssist: MastheadQuickAddButton | null } | null;
}

/** What the web page's masthead carries beyond the desktop's: the reader's long date, the headline sentence and the planner's door. */
export interface DayMastheadShape extends HomeMastheadShape {
  date: string;
  headline: string;
  /** What is left on the calendar today and nothing else: the subline's fallback, since the headline already states the counts. */
  agenda?: string | null;
  plan: { href: string; label: string };
}
