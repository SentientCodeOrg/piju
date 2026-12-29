/**
 * The schedule panel's fifteen glyphs, and the date cell's three.
 *
 * ⚠️ ONE TABLE, TWO SCREENS. This was Home's alone until `/mine`'s list gained
 * the same panel (work surfaces page 11, stage 2): a second copy would be a
 * second reading of `schedule-picker.blade.php`, and the two would drift the
 * first time that partial changed a glyph. `MineColumnIconsAgreeTest`'s own
 * argument, one layer down — the product states a glyph once.
 *
 * ⚠️ NAMES, NOT A THEME. Each is the Font Awesome class that partial prints on
 * the same control — `fa-calendar-day` on Today and on Start date,
 * `fa-sun`/`fa-calendar-plus`/`fa-moon` on the other three quick answers,
 * `fa-clock` on both time rows, `fa-bell` on the reminder, `fa-repeat` on the
 * rule, `fa-calendar-check` on "Ends on". Read off the view rather than chosen,
 * so the React panel and the drawer's own draw the same picture.
 *
 * ⚠️ AND THEY ARE MODULE CONSTANTS. `SchedulePicker` lists `glyphs` among its
 * memo dependencies; a fresh object per render would rebuild every panel body
 * on every keystroke on the page.
 */

import React from 'react';

import type { SchedulePickerGlyphs } from '../../../ui/app/schedule/SchedulePicker';

const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

export const SCHEDULE_GLYPHS: SchedulePickerGlyphs = {
  quickToday: icon('fas fa-calendar-day'),
  quickTomorrow: icon('fas fa-sun'),
  quickNextWeek: icon('fas fa-calendar-plus'),
  quickTonight: icon('fas fa-moon'),
  previousMonth: icon('fas fa-chevron-left'),
  thisMonth: icon('fas fa-calendar-day'),
  nextMonth: icon('fas fa-chevron-right'),
  time: icon('fas fa-clock'),
  reminder: icon('fas fa-bell'),
  repeat: icon('fas fa-repeat'),
  startDate: icon('fas fa-calendar-day'),
  endDate: icon('fas fa-calendar-check'),
  allDay: icon('fas fa-sun'),
  chevron: icon('fas fa-chevron-right'),
  tick: icon('fas fa-check'),
};

/** `far fa-calendar`, `fas fa-plus`, `fas fa-xmark` — `home-task-row.blade.php:174`'s own `emptyIcon` and `date-field.blade.php`'s two. */
export const DATE_EMPTY = icon('far fa-calendar');
export const DATE_PLUS = icon('fas fa-plus');
export const DATE_CLEAR = icon('fas fa-xmark');
