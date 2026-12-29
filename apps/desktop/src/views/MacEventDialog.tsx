/**
 * One Mac calendar event, opened — S1a of `dev-docs/2026-09-25-desktop-os-integration.md`.
 * The web's own event panel (`EventDetailDialog`, which a Google meeting opens)
 * in the desktop's modal layer, read-only: what EventKit said — the title, the
 * one line (day, clock, calendar), where and the notes — and no Hide and no
 * way out, because the event is Calendar.app's and edited there.
 */
import { useEffect } from 'react';
import { EventDetailDialog } from '@piju/ui/components/app/EventDetailDialog';
import { t } from '../../../../resources/js/lang/store.js';
import { eventWhen, titleOf, type LocalEvent } from '../chrome/localEvents';
import { useRegion } from '../region';
import { desktopLocale, workLabels } from '../screens/workLabels';
import { ModalLayer } from './shared';

const TITLE_ID = 'mac-event-title';

export function MacEventDialog({ event, onClose }: { event: LocalEvent; onClose(): void }) {
  const region = useRegion();
  // The ✕ takes the focus, so Escape, Enter and Tab all start inside the panel.
  useEffect(() => { document.querySelector<HTMLElement>('[data-testid="mac-event-close"]')?.focus(); }, [event.eventId]);
  return <ModalLayer labels={workLabels()} onCancel={onClose} maxWidth={512}>
    <div role="dialog" aria-modal="true" aria-labelledby={TITLE_ID} data-testid="mac-event-dialog"
      style={{ borderRadius: 14, overflow: 'hidden', boxShadow: 'var(--shadow-md)' }}>
      <EventDetailDialog
        titleId={TITLE_ID}
        title={titleOf(event)}
        content={{
          when: eventWhen(event, desktopLocale(), region.clock), hiddenNote: null, organizer: '', location: event.location ?? '',
          conferenceUrl: '', description: event.notes ?? '', guests: [], guestsMore: null, files: [], googleUrl: '',
        }}
        labels={{ organiser: '', where: t('event_where'), call: '', notes: t('event_notes'), guests: '', attachments: '', you: '', optional: '', openGoogle: '' }}
        icons={{ hide: null, google: null, away: null, file: null }}
        hideLabel="" hideBusy={false}
        onClose={onClose} closeLabel={t('close')}
        testID="mac-event"
      />
    </div>
  </ModalLayer>;
}
