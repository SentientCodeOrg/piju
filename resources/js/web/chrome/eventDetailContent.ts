/**
 * The server's meeting as `EventDetailDialog` draws it — shared by the web host
 * and the desktop's `GoogleEventDialog`, so the words and the guest mapping
 * are written once.
 */

import type {
  EventDetailContent,
  EventDetailGuest,
  EventDetailLabels,
  EventReply,
} from '@piju/ui/components/app/EventDetailDialog';

import { t } from '../t';
import { safeUrl, type EventDetailPayload } from './eventDetailStore';

/**
 * Google's four answers, lowercased — `event-detail.js:105`'s own `REPLIES`.
 * The stored value is never translated (a row written in one language is a row
 * the next language cannot read), so the mapping to words happens here and
 * nowhere else. Lowercased on the way in because `needsAction` would otherwise
 * need a key with a capital in it.
 */
const REPLIES: readonly EventReply[] = ['accepted', 'declined', 'tentative', 'needsaction'];

export function guestOf(person: {
  name?: string;
  email?: string;
  status?: string;
  self?: boolean;
  optional?: boolean;
}): EventDetailGuest {
  const raw = String(person.status ?? 'needsAction').toLowerCase();
  const reply: EventReply = (REPLIES as readonly string[]).includes(raw) ? (raw as EventReply) : 'needsaction';

  return {
    name: person.name || person.email || '',
    reply,
    replyLabel: t(`event_reply_${reply}`),
    self: person.self === true,
    optional: person.optional === true,
  };
}

/**
 * The server's answer as the box draws it — `event-detail.js`'s own `draw()`,
 * with every sentence resolved here because Tier A has no translator.
 */
export function contentOf(event: EventDetailPayload): EventDetailContent {
  // ⚠️ ONE LINE FOR THREE FACTS: when it is, which calendar it came off, and —
  // only where the reader has hidden it — that hiding did not remove it. The
  // third is the sentence that stops somebody pressing Hide and then reporting
  // the meeting as missing.
  const parts = [event.when ?? '', event.all_day ? t('event_all_day') : ''].filter((part) => part !== '');
  let line = parts.join(' · ');

  if (event.calendar) {
    line += (line !== '' ? ' · ' : '') + event.calendar;
  }

  const people = Array.isArray(event.attendees) ? event.attendees : [];
  // ⚠️ THE COUNT IS THE MEETING'S AND THE LIST MAY BE SHORTER — see
  // `GoogleEventNormaliser::ATTENDEES_MAX`, which keeps sixty of a
  // nine-hundred-person invite and counts them all. Saying "60 guests" for a
  // meeting with nine hundred is the one thing a guest list must not do.
  const total = Number(event.attendee_count) || people.length;

  // ⚠️ A FILE WHOSE ADDRESS DOES NOT SURVIVE `safeUrl()` IS DROPPED, not drawn
  // without a link — `fileList()`'s own early `return`. Its icon claims Drive,
  // and a row that went nowhere would be that icon lying.
  const files = (Array.isArray(event.attachments) ? event.attachments : [])
    .map((file) => ({ url: safeUrl(file.url), title: typeof file.title === 'string' ? file.title : '' }))
    .filter((file) => file.url !== '')
    .map((file) => ({ url: file.url, title: file.title !== '' ? file.title : file.url }));

  return {
    when: line,
    hiddenNote: event.hidden ? t('event_hidden_note') : null,
    organizer: event.organizer ? String(event.organizer) : '',
    location: event.location ? String(event.location) : '',
    conferenceUrl: safeUrl(event.conference_url),
    description: event.description ? String(event.description) : '',
    guests: people.map(guestOf),
    guestsMore: total > people.length ? t('event_guests_some', { shown: people.length, count: total }) : null,
    files,
    googleUrl: safeUrl(event.url),
  };
}

/** The dialog's own sentences. */
export function eventDetailLabels(): EventDetailLabels {
  return {
    organiser: t('event_organiser'),
    where: t('event_where'),
    call: t('event_call'),
    notes: t('event_notes'),
    guests: t('event_guests'),
    attachments: t('event_attachments'),
    you: t('event_you'),
    optional: t('event_optional'),
    openGoogle: t('event_open_google'),
  };
}
