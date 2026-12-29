import { tabBarStrings } from './generated/tab-bar';

export function tabBarLabels(locale: string) {
  const t = (key: string): string => tabBarStrings[locale]?.[key] ?? key;
  return {
    tabBar: t('mobile_tab_bar'),
    tabBarEdit: t('mobile_tab_bar_edit'),
    tabBarMax: t('mobile_tab_bar_max'),
    tabBarHidden: t('mobile_tab_bar_hidden'),
    tabBarFull: t('mobile_tab_bar_full'),
    tabBarPinned: t('mobile_tab_bar_pinned'),
    more: t('mobile_more'),
    settings: t('mobile_settings'),
    myTasks: t('mobile_my_tasks'),
    descHome: t('mobile_tab_desc_home'),
    descMine: t('mobile_tab_desc_mine'),
    descInbox: t('mobile_tab_desc_inbox'),
    descSearch: t('mobile_tab_desc_search'),
    descBoards: t('mobile_tab_desc_boards'),
    descFocus: t('mobile_tab_desc_focus'),
    descSettings: t('mobile_tab_desc_settings'),
    descNotes: t('mobile_tab_desc_notes'),
    habits: t('habits'),
    stats: t('stats'),
    descHabits: t('mobile_tab_desc_habits'),
    descStats: t('mobile_tab_desc_stats'),
    calendar: t('mobile_tab_calendar'),
    plan: t('mobile_tab_plan'),
    descCalendar: t('mobile_tab_desc_calendar'),
    descPlan: t('mobile_tab_desc_plan'),
  };
}
