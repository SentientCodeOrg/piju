/**
 * A Google Calendar meeting on the desktop — the web's `EventDetailDialogHost`
 * for a window with no Inertia page: the same `EventDetailDialog`, the same
 * mapping (`eventDetailContent.ts`), the read and the hide through the device
 * `transport` (`/api/v1/calendar/event[/hide]`, the routes the web's
 * `/account/google-calendar/event[/hide]` share a controller with).
 *
 * Plan and My Tasks' calendar/agenda mount `useGoogleEvents()`: a click opens
 * the dialog, and a right-click on a `[data-mine-cal-chip][data-event-id]`
 * arrives as the `EVENT_MENU` document event `chrome/contextMenu.ts` raises —
 * those chips draw no ⋯ for it to press. Home keeps its own row menu and
 * mounts the dialog alone.
 */
import { useEffect, useState, type ReactElement } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { EventDetailDialog, type EventDetailContent } from '@piju/ui/components/app/EventDetailDialog';
import { IDEMPOTENCY_HEADER, type Transport } from '@piju/core/wire/types';
import { t } from '../../../../resources/js/lang/store.js';
import { contentOf, eventDetailLabels } from '../../../../resources/js/web/chrome/eventDetailContent';
import { safeUrl, type EventDetailPayload } from '../../../../resources/js/web/chrome/eventDetailStore';
import { EVENT_MENU } from '../chrome/contextMenu';
import { flash } from '../chrome/FlashHost';
import { desktopLocale, workLabels } from '../screens/workLabels';
import type { FeedChip } from './MineCalendar';
import { MenuPanel, placeFor, type RowMenuPlace } from './MineRowMenu';
import { ModalLayer } from './shared';

const day = (ymd: string | null): string =>
  ymd ? new Intl.DateTimeFormat(desktopLocale(), { dateStyle: 'medium' }).format(new Date(`${ymd}T12:00:00`)) : '';

/** POST the state asked for; says whether it took, and flashes when it did not. */
export function hideEvent(transport: Transport, id: string, hidden: boolean): Promise<boolean> {
  return transport({ method: 'POST', path: '/api/v1/calendar/event/hide',
    headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: crypto.randomUUID() }, body: { id, hidden } })
    .then(answer => { if (answer.status < 300) return true; flash(t('save_failed'), 'danger'); return false; })
    .catch(() => { flash(t('save_failed'), 'danger'); return false; });
}

export function GoogleEventDialog({ id, title, when, url, hidden, transport, setHidden, onClose }: {
  id: string; title: string; when: string; url?: string | null; hidden: boolean; transport?: Transport;
  /** Resolves to whether the write took; the dialog flips its own button only then. */
  setHidden?(hidden: boolean): Promise<boolean> | void;
  onClose(): void;
}): ReactElement {
  const [event, setEvent] = useState<EventDetailPayload | null>(null);
  const [now, setNow] = useState(hidden);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!transport) return;
    let live = true;
    void transport({ method: 'GET', path: `/api/v1/calendar/event?id=${encodeURIComponent(id)}`, headers: { Accept: 'application/json' } })
      .then(answer => {
        const body = answer.body as { success?: boolean; event?: EventDetailPayload; error?: string } | null;
        if (!live) return;
        if (answer.status === 200 && body?.success) { setEvent(body.event ?? {}); return; }
        flash(body?.error || t('event_load_failed'), 'danger');
      }).catch(() => { if (live) flash(t('event_load_failed'), 'danger'); });
    return () => { live = false; };
  }, [id, transport]);
  const known: EventDetailContent = { when, hiddenNote: null, organizer: '', location: '', conferenceUrl: '', description: '', guests: [], guestsMore: null,
    files: [], googleUrl: safeUrl(url) };
  const content = { ...(event ? contentOf(event) : known), hiddenNote: now ? t('event_hidden_note') : null };
  const googleUrl = content.googleUrl || known.googleUrl;
  return <ModalLayer labels={workLabels()} onCancel={onClose} maxWidth={512}>
    <div role="dialog" aria-modal="true" aria-labelledby="desktop-google-event-title" data-testid="desktop-google-event-dialog"
      style={{ borderRadius: 14, overflow: 'hidden', boxShadow: 'var(--shadow-md)' }}>
      <EventDetailDialog
        titleId="desktop-google-event-title" title={event?.title || title}
        content={{ ...content, googleUrl }} labels={eventDetailLabels()}
        icons={{ hide: <i className={now ? 'fas fa-eye' : 'fas fa-eye-slash'} aria-hidden="true" />,
          google: <i className="fab fa-google" aria-hidden="true" />, away: <i className="fas fa-arrow-up-right-from-square" aria-hidden="true" />,
          file: <i className="fab fa-google-drive" aria-hidden="true" /> }}
        hideLabel={now ? t('event_show') : t('event_hide')} hideBusy={busy}
        onOpenGoogle={googleUrl ? () => { void openUrl(googleUrl); } : undefined}
        onHide={setHidden ? () => {
          setBusy(true);
          void Promise.resolve(setHidden(!now)).then(ok => { if (ok !== false) setNow(!now); }).finally(() => setBusy(false));
        } : undefined}
        onClose={onClose} closeLabel={t('close')} testID="desktop-google-event"
      />
    </div>
  </ModalLayer>;
}

/** The click, the right-click menu and the dialog for the Google chips a screen draws. */
export function useGoogleEvents({ transport, chips, onHidden }: {
  transport?: Transport; chips: FeedChip[]; onHidden(id: string, hidden: boolean): void;
}): { open(id: string): void; node: ReactElement } {
  const [shown, setShown] = useState<FeedChip | null>(null);
  const [menu, setMenu] = useState<{ chip: FeedChip; place: RowMenuPlace } | null>(null);
  const find = (id: string): FeedChip | undefined => chips.find(chip => chip.type === 'gcal' && chip.event_id === id);
  useEffect(() => {
    const on = (event: Event) => {
      const { eventId, x, y } = (event as CustomEvent<{ eventId: string; x: number; y: number }>).detail;
      const chip = chips.find(one => one.type === 'gcal' && one.event_id === eventId);
      if (chip) setMenu({ chip, place: placeFor({ left: x, right: x, top: y, bottom: y, pointer: true }, 150) });
    };
    document.addEventListener(EVENT_MENU, on);
    return () => document.removeEventListener(EVENT_MENU, on);
  }, [chips]);
  const hide = (chip: FeedChip, hidden: boolean): Promise<boolean> => transport
    ? hideEvent(transport, chip.event_id!, hidden).then(ok => { if (ok) onHidden(chip.event_id!, hidden); return ok; })
    : Promise.resolve(false);
  const link = safeUrl(menu?.chip.url);
  return { open: id => setShown(find(id) ?? null), node: <>
    {menu && <MenuPanel bare keys label={menu.chip.title} place={menu.place} onClose={() => setMenu(null)} items={[
      { key: 'details', label: t('event_open_details'), icon: 'fa-eye', onPress: () => { setShown(menu.chip); setMenu(null); } },
      ...(link ? [{ key: 'google', label: t('event_open_google'), icon: 'fa-arrow-up-right-from-square', onPress: () => { void openUrl(link); setMenu(null); } }] : []),
      ...(transport ? [{ key: 'hidden', label: t(menu.chip.event_hidden ? 'event_show' : 'event_hide'), icon: 'fa-eye-slash',
        onPress: () => { void hide(menu.chip, !menu.chip.event_hidden); setMenu(null); } }] : []),
    ]} />}
    {shown && <GoogleEventDialog id={shown.event_id!} title={shown.title} url={shown.url} transport={transport} hidden={shown.event_hidden === true}
      when={[shown.start && shown.start !== shown.due ? `${day(shown.start)} – ${day(shown.due)}` : day(shown.due), shown.time, shown.context].filter(Boolean).join(' · ')}
      setHidden={transport ? hidden => hide(shown, hidden) : undefined} onClose={() => setShown(null)} />}
  </> };
}
