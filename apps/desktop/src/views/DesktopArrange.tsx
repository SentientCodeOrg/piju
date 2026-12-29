import { renderArrangeToggle } from '../../../../resources/js/web/app/mine/ArrangeTogglePortal';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { MineArrangePanel, type MineArrangeFilter } from '@piju/ui/components/app/mine/MineArrangePanel';
import type { MineCalendarChipShape, MineCalendarChipVocabulary } from '@piju/ui/components/app/mine/MineCalendarChip';
import type { Db } from '@piju/core/store/db';
import { readMark, writeMark } from '@piju/core/store/store';
import { useMineArrangeOpen } from '../../../../resources/js/web/app/mine/useMineArrangeOpen';
import { arrangeMonthLabels, buildArrangeMonthCalc } from '../../../../resources/js/web/app/mine/arrangeMonthCalc';
import { HoistedPanel } from '../../../../resources/js/web/app/task/HoistedPanel';
import { t } from '../../../../resources/js/web/t';

const DEFAULT: MineArrangeFilter & { open: boolean | null } = { due: ['none'], group: 'list', space: null, hierarchy: true, hideCompleted: false, open: null };
const KEY = 'calendar_arrange';

type Props = {
  db?: Db; scopeId: string; chips: MineCalendarChipShape[]; days: Set<string>; today: string; anchor: string; first: 1 | 6 | 7;
  vocabulary: MineCalendarChipVocabulary; closeLabel: string; dropHint: string;
  icon(glyph: string): ReactNode; onOpenTask(id: number): void; onRowMenu(chip: MineCalendarChipShape): void; onPickDate(day: string): void;
};

export function DesktopArrange(props: Props) {
  const [saved, setSaved] = useState<typeof DEFAULT | null>(props.db ? null : DEFAULT);
  useEffect(() => {
    let live = true;
    if (props.db) void readMark(props.db, KEY).then(raw => {
      let next = DEFAULT;
      try {
        const value = JSON.parse(raw ?? 'null');
        if (value && Array.isArray(value.due)) next = { ...DEFAULT,
          due: value.due.includes('overdue') ? value.due.includes('none') ? ['none', 'overdue'] : ['overdue'] : ['none'],
          group: value.group === 'priority' ? 'priority' : 'list', space: Number.isInteger(value.space) ? value.space : null,
          hierarchy: value.hierarchy !== false, hideCompleted: value.hideCompleted === true, open: typeof value.open === 'boolean' ? value.open : null };
      } catch { /* An old or damaged preference uses the default. */ }
      if (live) setSaved(next);
    }).catch(() => { if (live) setSaved(DEFAULT); });
    return () => { live = false; };
  }, [props.db]);
  return saved && <Arrange {...props} initial={saved} />;
}

function Arrange({ initial, ...props }: Props & { initial: typeof DEFAULT }) {
  const [prefs, setPrefs] = useState(initial);
  const save = (next: typeof DEFAULT) => { setPrefs(next); if (props.db) void writeMark(props.db, KEY, JSON.stringify(next)); };
  const open = useMineArrangeOpen(props.scopeId, initial.open, value => save({ ...prefs, open: value }));
  const calc = useMemo(() => buildArrangeMonthCalc(props.first, props.today), [props.first, props.today]);
  // A remembered list outside this filtered scope must not hide every chip.
  const arrange = { ...prefs, space: props.chips.some(chip => chip.spaceId === prefs.space) ? prefs.space : null };
  return <MineArrangePanel renderToggle={renderArrangeToggle} open={open.open} onToggleOpen={open.onToggleOpen}
    chips={props.chips.filter(chip => chip.due === null)}
    overdueChips={prefs.due.includes('overdue') ? props.chips.filter(chip => !chip.done && chip.due !== null && chip.due < props.today && !props.days.has(chip.due)) : []}
    arrange={arrange} onArrangeChange={next => save({ ...next, open: open.storedOpen })}
    chipVocabulary={props.vocabulary} vocabulary={{ arrangeTasks: t('arrange_tasks'), arrange: t('arrange'), list: t('arrange_list'), priority: t('arrange_priority'),
      allLists: t('arrange_all_lists'), noDate: t('arrange_no_date'), close: props.closeLabel, dropHint: props.dropHint,
      filter: t('arrange_filter'), overdue: t('arrange_overdue'), hideHierarchy: t('arrange_hide_hierarchy'), hideCompleted: t('arrange_hide_completed') }}
    icon={props.icon} onOpenTask={props.onOpenTask} onRowMenu={props.onRowMenu}
    renderMenu={node => <HoistedPanel><div data-mine-floating="">{node}</div></HoistedPanel>}
    monthCalc={calc} monthToday={props.today} monthAnchor={props.anchor} monthLabels={arrangeMonthLabels()} onPickDate={props.onPickDate}
    testID="mine-arrange-panel" />;
}
