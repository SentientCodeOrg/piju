/**
 * `EventDetailDialog` — the box only. The portal, Escape, the backdrop, the
 * focus trap, the `inert` sweep, the two fetches, the chip gesture and the
 * `window.TasksEventDetail` shim are `EventDetailDialogHost.test.tsx`'s and
 * `eventDetailStore.test.ts`'s to cover; this file is everything the box does
 * with the props it is handed — `ConfirmDialog.test.tsx`'s own split, restated.
 *
 * One test per reference screenshot (`event--*.png`, taken at `de88cd6e` from
 * the running Blade page), plus the rules `resources/js/app/event-detail.js`
 * states in prose and the nine questions `tests/js/tasks-event-detail.test.mjs`
 * carries — the ones that are about the BOX rather than about the selectors.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  EventDetailDialog,
  type EventDetailContent,
  type EventDetailDialogProps,
} from '../../components/app/EventDetailDialog';
import { light } from '../../../../resources/js/tokens';

/** jsdom normalises an inline `color` to `rgb(…)`, whatever hex string set it — `Badge.test.tsx`'s own helper. */
function rgb(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

const TEST_ID = 'piju-event';

const LABELS = {
  organiser: 'Organised by',
  where: 'Where',
  call: 'Join the call',
  notes: 'Notes',
  guests: 'Guests',
  attachments: 'Attachments',
  you: 'you',
  optional: 'optional',
  openGoogle: 'Open in Google Calendar',
};

function content(overrides: Partial<EventDetailContent> = {}): EventDetailContent {
  return {
    when: 'Thursday 9:00 – 10:00 · Work',
    hiddenNote: null,
    organizer: '',
    location: '',
    conferenceUrl: '',
    description: '',
    guests: [],
    guestsMore: null,
    files: [],
    googleUrl: 'https://calendar.google.com/event?eid=abc',
    ...overrides,
  };
}

function props(overrides: Partial<EventDetailDialogProps> = {}): EventDetailDialogProps {
  return {
    titleId: 'event-title-id',
    title: 'Weekly planning',
    content: content(),
    labels: LABELS,
    icons: {
      hide: <span data-testid="the-hide-icon" />,
      google: <span data-testid="the-google-icon" />,
      away: <span data-testid="the-away-icon" />,
      file: <span data-testid="the-file-icon" />,
    },
    hideLabel: 'Hide from the calendar',
    hideBusy: false,
    onHide: vi.fn(),
    onClose: vi.fn(),
    closeLabel: 'Close',
    testID: TEST_ID,
    ...overrides,
  };
}

describe('the title', () => {
  it('carries the id the host needs for aria-labelledby', () => {
    render(<EventDetailDialog {...props({ titleId: 'my-title-id', title: 'Board meeting' })} />);

    expect(screen.getByTestId(`${TEST_ID}-title`).id).toBe('my-title-id');
    expect(screen.getByTestId(`${TEST_ID}-title`).textContent).toBe('Board meeting');
  });

  it('is a real heading, so a screen reader can land on it', () => {
    render(<EventDetailDialog {...props()} />);

    expect(screen.getByTestId(`${TEST_ID}-title`).tagName).toBe('H2');
  });
});

// ── One test per reference screenshot.

describe('matches the reference screenshots', () => {
  it('event--loading: the chip’s own title, nothing else, and a wordless hide', () => {
    render(<EventDetailDialog {...props({ title: 'Weekly planning', content: null, hideLabel: '' })} />);

    expect(screen.getByTestId(`${TEST_ID}-title`).textContent).toBe('Weekly planning');
    expect(screen.queryByTestId(`${TEST_ID}-when`)).toBeNull();
    expect(screen.queryByTestId(`${TEST_ID}-body`)).toBeNull();
    expect(screen.queryByTestId(`${TEST_ID}-google`)).toBeNull();
    expect(screen.getByTestId(`${TEST_ID}-hide`).textContent).toBe('');
  });

  it('event--timed-full: the one line, then organiser, where, notes and guests in that order', () => {
    render(
      <EventDetailDialog
        {...props({
          title: 'Weekly planning',
          content: content({
            when: 'Thursday 9:00 – 10:00 · Work',
            organizer: 'dev@piju.test',
            location: 'Studio, first floor',
            description: 'Bring the roadmap.',
            guests: [
              { name: 'Sam', reply: 'needsaction', replyLabel: 'No reply yet', self: false, optional: false },
              { name: 'Kim', reply: 'needsaction', replyLabel: 'No reply yet', self: false, optional: false },
            ],
          }),
        })}
      />
    );

    expect(screen.getByTestId(`${TEST_ID}-when`).textContent).toBe('Thursday 9:00 – 10:00 · Work');
    expect(screen.getByTestId(`${TEST_ID}-organiser`).textContent).toBe('dev@piju.test');
    expect(screen.getByTestId(`${TEST_ID}-where`).textContent).toBe('Studio, first floor');
    expect(screen.getByTestId(`${TEST_ID}-notes`).textContent).toBe('Bring the roadmap.');

    const body = screen.getByTestId(`${TEST_ID}-body`);
    const headings = Array.from(body.querySelectorAll('h3')).map((node) => node.textContent);

    expect(headings).toEqual(['Organised by', 'Where', 'Notes', 'Guests']);
  });

  it('event--all-day: the all-day word is in the one line, and there is no body at all', () => {
    render(
      <EventDetailDialog
        {...props({ title: 'Company offsite', content: content({ when: 'Friday · All day · Work' }) })}
      />
    );

    expect(screen.getByTestId(`${TEST_ID}-when`).textContent).toBe('Friday · All day · Work');
    expect(screen.queryByTestId(`${TEST_ID}-body`)).toBeNull();
    expect(screen.getByTestId(`${TEST_ID}-google`)).toBeTruthy();
  });

  it('event--minimal-no-extras: no body, and no way out to Google where the meeting has no address', () => {
    render(
      <EventDetailDialog
        {...props({ title: 'Focus block', content: content({ when: 'Monday 14:00 – 15:00', googleUrl: '' }) })}
      />
    );

    expect(screen.queryByTestId(`${TEST_ID}-body`)).toBeNull();
    expect(screen.queryByTestId(`${TEST_ID}-google`)).toBeNull();
    expect(screen.getByTestId(`${TEST_ID}-hide`)).toBeTruthy();
  });

  it('event--hidden: the note comes first, and the control says Show', () => {
    render(
      <EventDetailDialog
        {...props({
          title: 'Dentist',
          hideLabel: 'Show on the calendar',
          content: content({
            when: 'Tuesday 11:00 – 11:30 · Personal',
            hiddenNote: 'Hidden — still drawn, faintly, because the time is still taken.',
            organizer: 'dev@piju.test',
          }),
        })}
      />
    );

    const body = screen.getByTestId(`${TEST_ID}-body`);

    expect(screen.getByTestId(`${TEST_ID}-hidden-note`).textContent).toBe(
      'Hidden — still drawn, faintly, because the time is still taken.'
    );
    // First in the box, ahead of every section — the vanilla's own
    // `body.appendChild(note)` before any `section()` call.
    expect(body.textContent?.indexOf('Hidden —')).toBe(0);
    expect(screen.getByTestId(`${TEST_ID}-hide`).textContent).toBe('Show on the calendar');
  });

  it('event--with-conference-link: the call is a link, outward, and carries no heading of its own', () => {
    render(
      <EventDetailDialog
        {...props({
          title: 'Design review',
          content: content({ organizer: 'sam@piju.test', conferenceUrl: 'https://meet.google.com/abc-defg-hij' }),
        })}
      />
    );

    const call = screen.getByTestId(`${TEST_ID}-call`);

    expect(call.tagName).toBe('A');
    expect(call.getAttribute('href')).toBe('https://meet.google.com/abc-defg-hij');
    expect(call.getAttribute('target')).toBe('_blank');
    expect(call.getAttribute('rel')).toBe('noopener noreferrer');
    expect(call.textContent).toBe('Join the call');

    const headings = Array.from(screen.getByTestId(`${TEST_ID}-body`).querySelectorAll('h3')).map(
      (node) => node.textContent
    );

    expect(headings).toEqual(['Organised by']);
  });

  it('event--with-attachments: one row per file, each an outward link with Drive’s own mark', () => {
    render(
      <EventDetailDialog
        {...props({
          title: 'Board meeting',
          content: content({
            organizer: 'chair@piju.test',
            location: 'Room 2',
            description: 'Papers attached.',
            files: [{ url: 'https://drive.google.com/file/d/1', title: 'Agenda.pdf' }],
          }),
        })}
      />
    );

    const link = screen.getByTestId(`${TEST_ID}-file-0`);

    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('https://drive.google.com/file/d/1');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.textContent).toBe('Agenda.pdf');
    expect(screen.getAllByTestId('the-file-icon')).toHaveLength(1);
  });
});

// ⚠️ THE FAILED LOAD IS NOT A STATE OF THIS BOX AT ALL. The
// `event--load-failed-warns-and-closes` reference shot is a picture of a PAGE
// with a toast on it: `event-detail.js:598-605` hides the window and warns. The
// only thing this file can say about it is that there is no error slot here to
// draw one into — see `EventDetailDialogHost.test.tsx` for the behaviour.
describe('a failed load', () => {
  it('has no error slot in the box to be drawn into', () => {
    const { container } = render(
      <EventDetailDialog {...props({ title: 'Weekly planning', content: null, hideLabel: '' })} />
    );

    // The heading the chip supplied, the ✕, and not one word more: there is
    // nowhere in this box for a refusal to be written.
    expect(container.textContent).toBe('Weekly planning✕');
  });
});

describe('sections', () => {
  it('are drawn only where the meeting has something to put in them', () => {
    render(<EventDetailDialog {...props({ content: content() })} />);

    expect(screen.queryByTestId(`${TEST_ID}-section-organiser`)).toBeNull();
    expect(screen.queryByTestId(`${TEST_ID}-section-where`)).toBeNull();
    expect(screen.queryByTestId(`${TEST_ID}-section-notes`)).toBeNull();
    expect(screen.queryByTestId(`${TEST_ID}-section-guests`)).toBeNull();
    expect(screen.queryByTestId(`${TEST_ID}-section-attachments`)).toBeNull();
  });

  it('label each block with a real sub-heading', () => {
    render(<EventDetailDialog {...props({ content: content({ location: 'Room 2' }) })} />);

    const heading = screen.getByTestId(`${TEST_ID}-section-where`).querySelector('h3');

    expect(heading?.textContent).toBe('Where');
  });
});

describe('the agenda', () => {
  // ⚠️ THE NEWLINE, NOT THE PROPERTY. `.tasks-event-notes` reads `white-space:
  // pre-wrap` because `GoogleEventNormaliser` already flattened Google's HTML
  // into plain text with real newlines in it; `whiteSpace` is refused by
  // `@piju/ui`'s own `StyleSheet.create`, and it does not need writing —
  // react-native-web's `Text` carries `pre-wrap` in its base style and React
  // Native keeps a newline natively. What matters is that the newline reaches
  // the node rather than being collapsed or parsed away.
  it('keeps its paragraphs as text, never as markup', () => {
    render(
      <EventDetailDialog
        {...props({ content: content({ description: 'One.\n\nTwo <b>not bold</b>.' }) })}
      />
    );

    const notes = screen.getByTestId(`${TEST_ID}-notes`);

    expect(notes.textContent).toBe('One.\n\nTwo <b>not bold</b>.');
    expect(notes.querySelector('b')).toBeNull();
  });
});

describe('the guest list', () => {
  function guests(): EventDetailContent {
    return content({
      guests: [
        { name: 'Ada', reply: 'accepted', replyLabel: 'Coming', self: true, optional: false },
        { name: 'Bo', reply: 'declined', replyLabel: 'Not coming', self: false, optional: true },
        { name: 'Cy', reply: 'tentative', replyLabel: 'Maybe', self: false, optional: false },
        { name: 'Di', reply: 'needsaction', replyLabel: 'No reply yet', self: false, optional: false },
      ],
      guestsMore: '4 of 61 shown',
    });
  }

  it('draws all four reply states, in the meeting’s own order', () => {
    render(<EventDetailDialog {...props({ content: guests() })} />);

    expect(screen.getByTestId(`${TEST_ID}-reply-0`).textContent).toBe('Coming');
    expect(screen.getByTestId(`${TEST_ID}-reply-1`).textContent).toBe('Not coming');
    expect(screen.getByTestId(`${TEST_ID}-reply-2`).textContent).toBe('Maybe');
    expect(screen.getByTestId(`${TEST_ID}-reply-3`).textContent).toBe('No reply yet');
  });

  // ⚠️ "you" AND "optional" ARE MARKS ON THE NAME, not two more columns. The
  // list is read down the left edge; a reader looking for themselves in it
  // should not have to read across.
  it('marks (you) and · optional ON THE NAME', () => {
    render(<EventDetailDialog {...props({ content: guests() })} />);

    expect(screen.getByTestId(`${TEST_ID}-guest-0`).textContent).toBe('Ada (you)');
    expect(screen.getByTestId(`${TEST_ID}-guest-1`).textContent).toBe('Bo · optional');
    expect(screen.getByTestId(`${TEST_ID}-guest-2`).textContent).toBe('Cy');
  });

  // ⚠️ ONLY THE TWO ANSWERS WORTH A COLOUR. "Coming" and "Not coming" are facts
  // somebody stated; "Maybe" and "No reply yet" are the absence of one, and
  // colouring those would make a list of people who have not read their email
  // look like a list of problems.
  //
  // ⚠️ NAMES THE ACTUAL TOKENS, NOT ONLY THEIR INEQUALITY —
  // `app-drawer.css:5149-5150`'s own `.tasks-event-guest-reply.is-accepted`/
  // `.is-declined` pair is `var(--forest)`/`var(--brick)`; asserting only
  // that "coming" and "not coming" differ from "maybe" (and from each other)
  // would still pass with the two colours SWAPPED — "Coming" red, "Not
  // coming" green — so this pins each state to its own token.
  it('colours the two answers that are facts, and leaves the other two alone', () => {
    render(<EventDetailDialog {...props({ content: guests() })} />);

    const coming = screen.getByTestId(`${TEST_ID}-reply-0`).style.color;
    const not = screen.getByTestId(`${TEST_ID}-reply-1`).style.color;
    const maybe = screen.getByTestId(`${TEST_ID}-reply-2`).style.color;
    const none = screen.getByTestId(`${TEST_ID}-reply-3`).style.color;

    expect(coming).toBe(rgb(light.forest));
    expect(not).toBe(rgb(light.brick));
    expect(coming).not.toBe(maybe);
    expect(not).not.toBe(maybe);
    expect(coming).not.toBe(not);
    expect(none).toBe(maybe);
  });

  // ⚠️ THE COUNT IS THE MEETING'S AND THE LIST MAY BE SHORTER — see
  // `GoogleEventNormaliser::ATTENDEES_MAX`, which keeps sixty of a
  // nine-hundred-person invite and counts them all.
  it('says how many of the meeting’s guests are shown, when the list is short', () => {
    render(<EventDetailDialog {...props({ content: guests() })} />);

    expect(screen.getByTestId(`${TEST_ID}-guests-more`).textContent).toBe('4 of 61 shown');
  });

  it('says nothing extra when the list is whole', () => {
    render(<EventDetailDialog {...props({ content: content({ ...guests(), guestsMore: null }) })} />);

    expect(screen.queryByTestId(`${TEST_ID}-guests-more`)).toBeNull();
  });
});

describe('the foot', () => {
  it('hands the hide press straight back, once', () => {
    const onHide = vi.fn();

    render(<EventDetailDialog {...props({ onHide })} />);
    fireEvent.click(screen.getByTestId(`${TEST_ID}-hide`));

    expect(onHide).toHaveBeenCalledTimes(1);
  });

  // Desktop S1a: a Mac calendar's event is read-only — no Hide, and with no
  // way out either, no foot at all.
  it('draws no Hide without an onHide, and no foot when nothing is left in it', () => {
    render(<EventDetailDialog {...props({ onHide: undefined, content: content({ googleUrl: '' }) })} />);

    expect(screen.queryByTestId(`${TEST_ID}-hide`)).toBeNull();
    expect(screen.getByTestId(TEST_ID).textContent).not.toContain('Hide');
  });

  it('stands the hide control down while its write is in flight', () => {
    const onHide = vi.fn();

    render(<EventDetailDialog {...props({ onHide, hideBusy: true })} />);
    fireEvent.click(screen.getByTestId(`${TEST_ID}-hide`));

    expect(onHide).not.toHaveBeenCalled();
  });

  // ⚠️ AN ANCHOR AND NOT A BUTTON, because it really is a link and the reader
  // is entitled to middle-click it. `target="_blank"` with `noopener
  // noreferrer` because the destination is off-site and must be handed neither
  // a window reference nor a referrer.
  it('leaves for Google through a real outward link', () => {
    render(<EventDetailDialog {...props({ content: content({ googleUrl: 'https://calendar.google.com/x' }) })} />);

    const google = screen.getByTestId(`${TEST_ID}-google`);

    expect(google.tagName).toBe('A');
    expect(google.getAttribute('href')).toBe('https://calendar.google.com/x');
    expect(google.getAttribute('target')).toBe('_blank');
    expect(google.getAttribute('rel')).toBe('noopener noreferrer');
    expect(google.textContent).toContain('Open in Google Calendar');
  });

  it('uses the desktop system opener when supplied', () => {
    const onOpenGoogle = vi.fn();
    render(<EventDetailDialog {...props({ content: content({ googleUrl: 'https://calendar.google.com/x' }), onOpenGoogle })} />);
    const google = screen.getByTestId(`${TEST_ID}-google`);
    expect(google.getAttribute('href')).toBeNull();
    fireEvent.click(google);
    expect(onOpenGoogle).toHaveBeenCalledTimes(1);
  });

  it('closes on the ✕, with an accessible name rather than a glyph', () => {
    const onClose = vi.fn();

    render(<EventDetailDialog {...props({ onClose })} />);

    const close = screen.getByTestId(`${TEST_ID}-close`);

    expect(close.getAttribute('aria-label')).toBe('Close');
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('the glyphs', () => {
  // ⚠️ THEY ARRIVE AS NODES, NOT AS FONT AWESOME CLASS STRINGS. Which of the
  // eye pair arrives is the HOST's decision, because it is the same decision as
  // the word beside it and the two must never disagree.
  it('are drawn exactly as handed over, and left out when there are none', () => {
    const { rerender } = render(<EventDetailDialog {...props()} />);

    expect(screen.getByTestId('the-hide-icon')).toBeTruthy();
    expect(screen.getByTestId('the-google-icon')).toBeTruthy();
    expect(screen.getByTestId('the-away-icon')).toBeTruthy();

    rerender(
      <EventDetailDialog {...props({ icons: { hide: null, google: null, away: null, file: null } })} />
    );

    expect(screen.queryByTestId('the-hide-icon')).toBeNull();
    expect(screen.queryByTestId('the-google-icon')).toBeNull();
    expect(screen.queryByTestId('the-away-icon')).toBeNull();
  });
});

/**
 * ⚠️ THE BOX, AND IT IS THE FAMILY'S RATHER THAN THE BLADE'S — the user's own
 * ruling of 2026-09-17, recorded in full on `EventDetailDialog.tsx`'s `dialog`
 * style. The round-4a screenshots showed the React dialogs sitting roomier
 * than the partials they replace; the roominess was KEPT as the house pattern
 * and this panel — the one member of the set still drawing the Blade's own
 * numbers — was brought UP to `ConfirmDialog`/`PromptDialog`/
 * `BlockRepeatDialog`, not those three brought down to it.
 *
 * These three questions exist because nothing pinned any of them: padding,
 * title and ✕ could each have drifted back to 16 / 16-21.6 / a padded
 * rectangle without a single test noticing. `PromptDialog.test.tsx`'s own
 * label measurements are the shape they follow.
 */
describe('the box', () => {
  it('pads 20, the family’s own padding and not the Blade’s 1rem', () => {
    render(<EventDetailDialog {...props()} />);

    const style = getComputedStyle(screen.getByTestId(TEST_ID));

    expect(style.paddingTop).toBe('20px');
    expect(style.paddingRight).toBe('20px');
    expect(style.paddingBottom).toBe('20px');
    expect(style.paddingLeft).toBe('20px');
  });

  it('draws its heading at the family’s 17/24, not the 16/21.6 it shipped with', () => {
    render(<EventDetailDialog {...props()} />);

    const style = getComputedStyle(screen.getByTestId(`${TEST_ID}-title`));

    // ⚠️ STILL PLAIN PX, DELIBERATELY — NOT `rem()`. `remify()` feeds this
    // `<Text role="heading">` a `rem` string (it renders a real `<h2>`, per
    // react-native-web's own role→element table), but jsdom's own computed-
    // style engine resolves a HEADING element's font-size to an absolute
    // pixel value regardless of the unit specified — the same real-browser
    // rule that font-size is always reported resolved, never as `rem`/`em`.
    // Measured: this element's inline style reads `font-size: 1.0625rem` and
    // `getComputedStyle` still answers `17px`, so asserting the resolved
    // pixel value is correct here and `rem(17)` would be the wrong answer,
    // not a stricter one.
    expect(style.fontSize).toBe('17px');
    expect(style.lineHeight).toBe('24px');
    expect(style.fontWeight).toBe('700');
  });

  // The ✕ is a 32×32 square at radius 8 in every other dialog in the set; it
  // was a ~20×26 padded rectangle at radius 6 here, which is the smallest
  // close target in the product and the one a pointer had to aim at.
  it('gives the ✕ the family’s square 32×32 hit box at radius 8', () => {
    render(<EventDetailDialog {...props()} />);

    const style = getComputedStyle(screen.getByTestId(`${TEST_ID}-close`));

    expect(style.width).toBe('32px');
    expect(style.height).toBe('32px');
    expect(style.borderTopLeftRadius).toBe('8px');
  });
});
