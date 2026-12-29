/**
 * The Calendar's event feed and its chip builders, shared with Plan my day
 * (`dev-docs/2026-10-01-mobile-plan-my-day.md`, B6). Moved verbatim out of
 * `CalendarScreen.tsx`.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking } from 'react-native';

import { colour, muteColour } from '../theme';
import { useApp } from '../state';
import type { useDeviceEvents } from '../useDeviceEvents';
import type { DeviceEvent } from '../deviceEvents';
import type { Card } from '@piju/core/view/cards';
import { clockTime as trimClock } from '@piju/core/when/format';
import { readCalendarFeed, type FeedBlockMeta, type FeedChip } from '@piju/core/wire/calendarFeed';
import { dropTwins, feedChip } from '@piju/ui/components/app/mine/calendarItems';
import type { MineCalendarChipShape } from '@piju/ui/components/app/mine/MineCalendarChip';
import type { BlockRepeatLabels } from '@piju/ui/components/app/blockRepeatSpec';

export interface CalendarBlock {
  tenant_id: number;
  id: number;
  task_id: number | null;
  title: string | null;
  block_date: string;
  start_time: string;
  duration_minutes: number;
  completed_at: string | null;
}

/** `here`: the space whose calendar this is — its own tasks name no space, the page already does. */
export function cardToChip(card: Card, ranged = false, me: number | null = null, here: { tenantId: number; spaceId: number } | null = null): MineCalendarChipShape {
  const kind = card.type === 'milestone' || card.type === 'approval' ? card.type : 'task';
  // O5: only High and Urgent say their word. A blanked chip would read as medium's lane
  // (`MineCalendarChip`'s fallback), so low and medium keep the lane they had, from the phone's own palette.
  const loud = card.priority === 'urgent' || card.priority === 'high';
  const lane = card.priority === 'low' ? colour.lineStrong : card.priority === 'medium' ? colour.accent : null;

  return {
    taskId: card.id, eventId: null, blockId: null, title: card.title,
    due: card.dueDate, start: ranged && card.startDate && card.dueDate && card.startDate <= card.dueDate ? card.startDate : null, time: trimClock(card.dueTime),
    minutes: card.durationMinutes, kind, done: card.done,
    priority: loud ? card.priority as never : '',
    color: lane, canEdit: false, repeats: false, rank: '', fields: [],
    labels: card.labels.map((one) => ({ id: one.id, name: one.name, color: muteColour(one.color) })),
    // The reader's own face on their own calendar is nothing new (`TaskRow`'s `hideSelf`, the same rule).
    assignee: card.assignee && !(me !== null && card.assignedTo === me) ? { name: card.assignee.name, initials: card.assignee.initials } : null,
    context: here && card.tenantId === here.tenantId && card.spaceId === here.spaceId ? null : card.spaceName ?? card.workspaceName, eventHidden: false,
  };
}

export function blockToChip(block: CalendarBlock, task: Card | undefined, title: string): MineCalendarChipShape {
  return {
    taskId: null, eventId: null, blockId: String(block.id),
    title, due: block.block_date, start: null,
    time: trimClock(block.start_time), minutes: block.duration_minutes, kind: 'time_block',
    done: Boolean(block.completed_at), priority: '', color: null, canEdit: false, repeats: false,
    rank: '', fields: [], labels: task ? task.labels.map((one) => ({ id: one.id, name: one.name, color: muteColour(one.color) })) : [],
    assignee: null, context: null, eventHidden: false, blockLinkedTaskId: block.task_id ?? null,
  };
}

/**
 * Google and subscribed events (`dev-docs/2026-09-29-calendar-events-on-clients.md`)
 * for `from..to` — read from the device's month rows, refreshed when online —
 * merged with the phone's own calendars behind the SAME `chipsFor`/`open` the
 * screen already draws. Server wins a twin. A gcal chip opens its Google link;
 * an ics chip is inert.
 */
export function useCalendarEvents(device: ReturnType<typeof useDeviceEvents>, from: string, to: string, off = false) {
  const app = useApp();
  const online = !!app.transport && !app.offline;
  const [wires, setWires] = useState<FeedChip[]>([]);
  const [blockMeta, setBlockMeta] = useState<Record<number, FeedBlockMeta>>({});
  const [repeatLabels, setRepeatLabels] = useState<BlockRepeatLabels | null>(null);

  useEffect(() => {
    // A space calendar is a shared screen: one reader's Google and subscribed feeds have no business on it.
    if (off) return undefined;

    let live = true;

    // The disk first, then the network: a stale month never hides the cached one while it is fetched.
    const read = async (network: boolean) => {
      const slice = await readCalendarFeed(app.transport ?? undefined, app.db, from, to, { online: network });

      if (!live) return;
      setWires(slice.chips);
      // Each block's repeat rule, and the repeat dialog's words (desktop `MineCalendar.tsx:299-300`).
      setBlockMeta(Object.fromEntries(Object.values(slice.blocks).flat().map((meta) => [meta.block_id, meta])));
      setRepeatLabels(slice.repeatLabels as BlockRepeatLabels | null);
    };

    void read(false).then(() => (online ? read(true) : undefined)).catch(() => undefined);

    return () => { live = false; };
  }, [app.db, app.transport, online, app.revision, from, to, off]);

  // The index keeps a key unique: one Google event in two of the reader's calendars arrives twice.
  const drawn = useMemo(() => wires.map((wire, at): DeviceEvent => {
    const key = `feed:${at}:${wire.type === 'gcal' && wire.event_id ? wire.event_id : `${wire.title}|${wire.start}|${wire.due}|${wire.time}`}`;

    return { key, id: key, startDate: '', chip: feedChip(wire) };
  }), [wires]);
  // A press arrives with the row key (month panel) or the chip's event id (agenda); both find the link.
  const links = useMemo(() => new Map(wires.flatMap((wire, at) => (wire.type === 'gcal' && wire.url
    ? [[drawn[at].key, wire.url] as const, ...(wire.event_id ? [[wire.event_id, wire.url] as const] : [])] : []))), [wires, drawn]);
  const chipsFor = useCallback((ymd: string): DeviceEvent[] => {
    const own = drawn.filter(({ chip }) => chip.due !== null && (chip.start ?? chip.due) <= ymd && chip.due >= ymd);
    const phone = device.chipsFor(ymd);

    if (own.length === 0) return phone;

    const kept = new Set(dropTwins(own.map((one) => one.chip), phone.map((one) => one.chip)));

    return [...own, ...phone.filter((one) => kept.has(one.chip))];
  }, [drawn, device.chipsFor]);
  const open = useCallback((key: string) => {
    const link = links.get(key);

    if (link !== undefined) void Linking.openURL(link).catch(() => undefined);
    else if (!drawn.some((one) => one.key === key || one.chip.eventId === key)) device.open(key);
  }, [links, drawn, device.open]);

  return { chipsFor, open, any: drawn.length > 0, blockMeta, repeatLabels };
}
