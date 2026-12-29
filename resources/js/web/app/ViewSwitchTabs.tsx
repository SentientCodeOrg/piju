/**
 * {@link ViewSwitch}'s body, with no Inertia in it: `link` draws an
 * `item.inertia` tab. The web passes Inertia's `<Link>` (`ViewSwitch.tsx`,
 * whose docblock is this control's contract); the desktop passes nothing, so
 * its bundle never pulls `@inertiajs/*` through here.
 */
import React from 'react';

import type { ActivityTab } from '@piju/ui/components/app/index';
import { CalendarModeMenu } from './mine/CalendarModeMenu';

export interface ViewSwitchProps {
  tabs: { label: string; items: ActivityTab[] };
}

/** What draws an `item.inertia` tab — Inertia's `<Link>` on the web. */
export type ViewSwitchLink = React.ComponentType<{
  className?: string;
  href: string;
  title?: string;
  onClick?: () => void;
  'data-testid'?: string;
  'data-calendar-mode'?: string;
  children?: React.ReactNode;
}>;

export function ViewSwitchTabs({ tabs, link: Link, onCalendarMode }: ViewSwitchProps & {
  /** Absent: every tab is a plain `<a>`, whatever `item.inertia` says (the desktop, which has no Inertia). */
  link?: ViewSwitchLink;
  /** A pick from the Calendar tab's dropdown, before its link navigates — the web remembers it. */
  onCalendarMode?: (mode: string) => void;
}): React.ReactElement {
  const anchor = (item: ActivityTab, props: React.ComponentProps<ViewSwitchLink>): React.ReactElement =>
    item.inertia && Link ? <Link {...props} /> : <a {...props} />;

  const tab = (item: ActivityTab): React.ReactElement =>
    anchor(item, {
      className: item.current ? 'active' : '',
      href: item.href,
      title: item.label,
      'data-testid': `view-switch-${item.key}`,
      children: <><i className={item.glyph}></i><span className="tasks-segmented-label">{item.label}</span></>,
    });

  return (
    <span className="tasks-segmented" data-view-switch data-testid="view-switch">
      {tabs.items.map((item) =>
        item.key === 'calendar' && item.current ? (
          // The calendar's own host portals its mode menu in here (`CalendarModeMenu`).
          <span key={item.key} className="tasks-calendar-tab" data-mine-calendar-tab-slot>
            <a className="active" href={item.href} data-testid="view-switch-calendar"><i className={item.glyph} /><span className="tasks-segmented-label">{item.label}</span></a>
          </span>
        ) : item.key === 'calendar' && item.modes ? (
          // Off the calendar the tab still goes there; its caret goes straight to a mode.
          <span key={item.key} className="tasks-calendar-tab">
            <CalendarModeMenu
              tab={tab(item)}
              label={item.modesLabel ?? item.label}
              modes={item.modes}
              renderLink={(href, content, options) => anchor(item, {
                href, title: options?.title, 'data-testid': options?.testID,
                'data-calendar-mode': String(options?.dataSet?.calendarMode ?? ''), children: content,
                onClick: () => onCalendarMode?.(String(options?.dataSet?.calendarMode ?? '')),
              })}
              icon={(glyph) => <i className={glyph} aria-hidden="true" />}
              testID="view-switch-calendar-modes"
            />
          </span>
        ) : (
          <React.Fragment key={item.key}>{tab(item)}</React.Fragment>
        )
      )}
    </span>
  );
}
