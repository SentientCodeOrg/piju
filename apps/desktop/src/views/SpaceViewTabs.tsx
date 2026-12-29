import { useMemo, useRef } from 'react';
import { mineLabels } from '@piju/ui/mine-labels';
import { ViewSwitchTabs, type ViewSwitchLink } from '../../../../resources/js/web/app/ViewSwitchTabs';
import { t } from '../../../../resources/js/lang/store.js';
import { desktopLocale } from '../screens/workLabels';
import { calendarTabFace, calendarTabModes, type CalendarMode } from './mineCalendarPlan';

/** The same space navigation for locally projected Notes and offline Files; `view:calendar:week` is a Calendar-dropdown pick. */
export function SpaceViewTabs({ current, onView, calendarMode }: { current: string; onView(view: string, mode?: CalendarMode): void; calendarMode?: CalendarMode }) {
  const words = mineLabels(desktopLocale());
  const choose = useRef(onView);
  choose.current = onView;
  // ⚠️ ONE COMPONENT FOR THE MOUNT: a `Link` made afresh each render is a new type, so every
  // re-render (each sync revision) unmounted and rebuilt every tab under the reader.
  const Link = useMemo<ViewSwitchLink>(() => function Link({ href, onClick, ...props }) {
    return <a {...props} href={href} onClick={event => {
      event.preventDefault(); onClick?.();
      const [view, mode] = href.slice(5).split(':');
      choose.current(view, mode as CalendarMode | undefined);
    }} />;
  }, []);
  return <ViewSwitchTabs link={Link} tabs={{ label: words.view, items: [
    ...(['board', 'list', 'calendar', 'timeline'] as const).map(key => ({ key, label: words[key], glyph: { board: 'fas fa-table-columns', list: 'fas fa-list', calendar: 'fas fa-calendar-days', timeline: 'fas fa-chart-gantt' }[key] })),
    { key: 'notes', label: t('notes_index_title'), glyph: 'fas fa-note-sticky' },
    { key: 'files', label: t('desktop_files_title'), glyph: 'fas fa-paperclip' },
    { key: 'activity', label: t('desktop_nav_activity'), glyph: 'fas fa-wave-square' },
  ].map(item => ({ ...item, href: `view:${item.key}`, current: item.key === current, inertia: true,
    ...(item.key === 'calendar' ? { ...calendarTabFace(calendarMode, words.calendarChrome.mode), modesLabel: words.calendarChrome.window, modes: calendarTabModes(words.calendarChrome.mode, mode => `view:calendar:${mode}`) } : {}) })) }} />;
}
