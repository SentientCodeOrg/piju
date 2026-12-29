import { mobileStrings } from './generated/mobile';
import { surfaceLabels } from './surface-labels';
import { choice } from './mine-labels';
import type { SpaceNavigationLabels } from './components/app/SpaceNavigation';

export function spaceNavigationLabels(locale: string): SpaceNavigationLabels & { opened: string; hideRecent: string; clearRecent: string } {
  const t = (key: string) => mobileStrings[locale]?.[key] ?? key;
  return {
    switchSpace: t('space_switcher'), pinned: t('pinned'), recent: t('spaces_recently_visited'),
    opened: t('spaces_recently_opened'), all: t('your_spaces_all'), search: t('spaces_search_placeholder'),
    searchAll: t('spaces_search_all'), recentEmpty: t('spaces_recent_empty'), more: surfaceLabels(locale).homeShowMore,
    hideRecent: t('spaces_hide_recent'), clearRecent: t('spaces_clear_recent'),
    empty: t('spaces_none_match'), pin: t('pin_space'), unpin: t('unpin_space'), close: t('close'),
    taskCount: count => choice(t('open_count'), count),
  };
}
