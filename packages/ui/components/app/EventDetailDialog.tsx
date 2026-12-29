/**
 * One Google Calendar meeting, opened HERE — the box only. The Tier A twin of
 * `resources/views/app/partials/event-detail.blade.php` plus everything
 * `resources/js/app/event-detail.js`'s own `draw()`/`drawFoot()`/`drawLoading()`
 * put into it, which is almost all of it: that partial ships an empty shell and
 * the script writes every word. Read `event-detail.js` in full before this
 * file; `ConfirmDialog.tsx` and `PromptDialog.tsx` are the shape this follows.
 *
 * ⚠️ THE CHIP STOPPED BEING A LINK, AND THAT IS WHY THIS EXISTS. A Google event
 * on the grid was an anchor to calendar.google.com, so the only answer this
 * product had to "what is this meeting?" was somebody else's website and the
 * loss of the month the reader was looking at. Google is one control on the
 * foot and one row on the ⋯ menu, because the meeting is Google's and it is
 * EDITED there.
 *
 * ⚠️ TIER A: PROPS AND CALLBACKS, NOTHING ELSE. No DOM, no `react-dom`, no
 * transport, no translator. The portal, the fixed backdrop, `role="dialog"` +
 * `aria-modal`, Escape, the backdrop press, the focus trap, the `inert` sweep,
 * the two fetches, the chip gesture and the `window.TasksEventDetail` shim are
 * all `resources/js/web/chrome/EventDetailDialogHost.tsx`'s and
 * `eventDetailStore.ts`'s — the same split every other dialog in this round
 * states.
 *
 * ⚠️ NOTHING HERE IS DRAWN AS MARKUP, AND SAYING SO IS A GUARD RATHER THAN A
 * PROMISE. Every string in a meeting was typed by somebody outside this
 * product — a title, an agenda, a guest's display name, an attachment's
 * filename — and `event-detail.js`'s own answer was `createElement` +
 * `textContent`, never `innerHTML`. Tier A could not do otherwise if it wanted
 * to: `TierAStaysPortableTest` refuses `dangerouslySetInnerHTML` and every raw
 * HTML tag as source text anywhere under `resources/js/ui/`, and reads inside
 * comments too. A `Text` node takes a string and draws a string.
 *
 * ⚠️ THE TWO URLS ARRIVE ALREADY REFUSED-OR-ACCEPTED. `safeUrl()` lives in
 * `eventDetailStore.ts` and every `url` this file is handed — the meeting's own
 * address, the conference link, each attachment's — has been through it, so an
 * empty string here means "no link" and is drawn as no control at all. This
 * file re-checks nothing: a second copy of that rule is a second place it can
 * drift from the first.
 *
 * ⚠️ THE AGENDA KEEPS ITS PARAGRAPHS WITHOUT A STYLE PROPERTY, AND THAT IS
 * MEASURED, NOT ASSUMED. `.tasks-event-notes` reads `white-space: pre-wrap`
 * because the stored value is already plain text — `GoogleEventNormaliser`
 * flattens Google's HTML on the way in and turns its breaks into newlines — so
 * only the collapsing had to be turned off. `whiteSpace` is in
 * `packages/ui/style.ts`'s own `REFUSED` map ("React Native wraps by default"),
 * and it does not need to be written here: react-native-web's `Text` carries
 * `whiteSpace: 'pre-wrap'` in its OWN base style
 * (`node_modules/react-native-web/dist/exports/Text/index.js:157`), and React
 * Native's `Text` keeps a newline natively. The behaviour survives the port
 * with nothing written down, which is why `EventDetailDialog.test.tsx` asserts
 * the newline rather than the property.
 *
 * ⚠️ "you" AND "optional" ARE MARKS ON THE NAME, not two more columns —
 * `event-detail.js:220-229`'s own rule. The list is read down the left edge; a
 * reader looking for themselves in it should not have to read across. They are
 * nested `Text`s inside the name's own `Text` for exactly that reason.
 *
 * ⚠️ THE GUEST COUNT IS THE MEETING'S AND THE LIST MAY BE SHORTER — see
 * `GoogleEventNormaliser::ATTENDEES_MAX`, which keeps sixty of a
 * nine-hundred-person invite and counts them all. The overflow line arrives as
 * a finished sentence (`guestsMore`), already filled in from
 * `event_guests_some`'s `:shown`/`:count`, because this file has no translator
 * to fill it in with.
 *
 * ⚠️ SECTIONS ARE DRAWN ONLY WHERE THERE IS SOMETHING IN THEM.
 * `event-detail.js:183-190`'s own rule: most meetings have no agenda, plenty
 * have no guests and almost none have a Drive file; a panel of empty headings
 * says less about the meeting than a short one does.
 *
 * ⚠️ `content: null` IS THE LOADING STATE, AND IT IS A REAL ONE — the
 * `event--loading` reference shot. The heading is the title off the chip the
 * reader just pressed (the host reads it; see `drawLoading()` on why an empty
 * heading reads as broken on a slow connection), the `when` line is empty, the
 * body is not drawn at all, the Google control is absent and the Hide control
 * is drawn with its glyph and NO word. A failed load draws nothing here at all:
 * the host hides the window and raises a flash instead
 * (`event-detail.js:598-605`), which is what the `event--load-failed-warns-
 * and-closes` shot is a picture of — a PAGE, not a dialog.
 *
 * ⚠️ THE FOOT IS NOT `.tasks-prompt-foot`, AND NEITHER CONTROL IS AN ANSWER TO
 * A QUESTION. Nothing on this panel is destructive and nothing needs
 * confirming, so there is no filled green Go: two quiet controls at opposite
 * ends — the softer one changes how THIS product draws the meeting, the
 * outlined one leaves for the place it is edited. `app-drawer.css:4956-5058` is
 * the argument in full, including why the Google mark is monochrome.
 *
 * ⚠️ THE GLYPHS ARRIVE AS NODES, NOT AS FONT AWESOME CLASS STRINGS —
 * `ConfirmDialog.tsx`'s own `icon` contract, restated: this file "knows what an
 * icon is on no platform" (`TrashRow.tsx`'s own words), so the web container
 * turns `fas fa-eye-slash` into a node and hands the result down. Which of the
 * eye pair arrives is the HOST's decision, because it is the same decision as
 * the word beside it (`event_hide` / `event_show`) and the two must never
 * disagree.
 */

import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

/**
 * Google's four answers, lowercased — `event-detail.js:105`'s own `REPLIES`.
 * The STORED value is never translated (a row written in one language is a row
 * the next language cannot read), so what crosses into this file is the
 * vocabulary plus the finished word for it.
 */
export type EventReply = 'accepted' | 'declined' | 'tentative' | 'needsaction';

export interface EventDetailGuest {
  /** Their display name, or their address where Google gave no name. */
  name: string;
  /** Already lowercased and folded to the four — anything else arrives as `needsaction`. */
  reply: EventReply;
  /** That answer in the reader's own language, already translated. */
  replyLabel: string;
  /** Marked `(you)` on the name. */
  self: boolean;
  /** Marked `· optional` on the name. */
  optional: boolean;
}

export interface EventDetailFile {
  /** Already through `safeUrl()` — a row whose address did not survive it never reaches this file. */
  url: string;
  /** The filename Google gave, or the address itself where it gave none. */
  title: string;
}

/** The section headings, the two marks and the two control words, already translated. */
export interface EventDetailLabels {
  organiser: string;
  where: string;
  /** The conference link's own word — "Join the call". It is a link, not a heading. */
  call: string;
  notes: string;
  guests: string;
  attachments: string;
  /** The mark on a guest's own name — drawn as ` (you)`. */
  you: string;
  /** The other mark on a name — drawn as ` · optional`. */
  optional: string;
  /** The outward control's word — "Open in Google Calendar". */
  openGoogle: string;
}

/** The glyphs, as ready-to-draw nodes — see this file's own docblock. */
export interface EventDetailIcons {
  /** The eye or the crossed eye, whichever matches `hideLabel`. */
  hide: React.ReactNode | null;
  /** Google's own mark, monochrome by decision. */
  google: React.ReactNode | null;
  /** The little "this leaves the page" arrow. */
  away: React.ReactNode | null;
  /** Drive's mark, drawn once per attachment row. */
  file: React.ReactNode | null;
}

/** The meeting itself, once the answer has arrived. `null` is the loading state. */
export interface EventDetailContent {
  /**
   * One line for three facts — when it is, whether it is all day, and which
   * calendar it came off — already joined with `' · '` by the host, because
   * both of the words in it are translated ones.
   */
  when: string;
  /**
   * The sentence that says hiding is not removing, or `null`. It is what stops
   * somebody pressing Hide and then reporting the meeting as missing.
   */
  hiddenNote: string | null;
  organizer: string;
  location: string;
  /** Already through `safeUrl()`; `''` means there is no call to join. */
  conferenceUrl: string;
  description: string;
  guests: EventDetailGuest[];
  /** `:shown of :count shown`, already filled in — or `null` where the list is whole. */
  guestsMore: string | null;
  files: EventDetailFile[];
  /** Already through `safeUrl()`; `''` hides the outward control entirely. */
  googleUrl: string;
}

export interface EventDetailDialogProps {
  /** Stamped onto the title `Text`; the host's own box carries `aria-labelledby` pointing at it. */
  titleId: string;
  /** The meeting's name — or, while `content` is `null`, the title off the chip that was pressed. */
  title: string;
  /** `null` until the answer arrives. See this file's own docblock on the loading state. */
  content: EventDetailContent | null;
  labels: EventDetailLabels;
  icons: EventDetailIcons;
  /** "Hide from the calendar" / "Show on the calendar". Empty while loading, exactly as the reference draws it. */
  hideLabel: string;
  /** The hide is in flight; the control stands down until the server has answered. */
  hideBusy: boolean;
  /** Absent: no Hide at all — a Mac calendar's event (desktop S1a) is this product's to read, never to hide. */
  onHide?: () => void;
  /** Desktop opens external links through its system opener. */
  onOpenGoogle?: () => void;
  onClose: () => void;
  /** The ✕'s accessible name — "Close", already translated by the host. */
  closeLabel: string;
  /**
   * The scrolling body's cap. The portable default is `.tasks-event-detail`'s
   * own `26rem` arm; the web container passes the CSS `min(52vh, 26rem)` that
   * stylesheet actually writes, which no portable value can express. Capped at
   * all because an all-hands with sixty names in it would otherwise push the
   * two controls off the bottom of the screen — and Hide is exactly what the
   * reader opened a shouty meeting to reach.
   */
  bodyMaxHeight?: number | string;
  testID?: string;
}

/** `.tasks-event-detail`'s own `26rem`, the arm of its `min()` that is a plain number. */
const BODY_MAX_HEIGHT = 416;

export function EventDetailDialog(props: EventDetailDialogProps): React.ReactElement {
  const tokens = useTokens();
  const content = props.content;

  /**
   * ⚠️ HOVER HELD AS STATE RATHER THAN READ OFF `Pressable`'s STYLE CALLBACK,
   * FOR THE ONE CASE THAT CALLBACK CANNOT REACH: both of these controls change
   * the colour of a CHILD `Text` on hover, not only their own background
   * (`.tasks-prompt-close:hover` and `.tasks-event-act.is-quiet:hover` each set
   * `color: var(--ink)` alongside the tint, and in the reference that colour is
   * inherited by the word inside). `@piju/ui`'s `Pressable` takes
   * `children: React.ReactNode`, never react-native-web's function form, so
   * the state has to be here — `PressableProps.onHoverIn`'s own docblock names
   * exactly this shape ("a control whose hover has to redress a SIBLING or an
   * ANCESTOR"). A `Text` does not inherit a colour on native the way it does in
   * a browser, so leaving the child unstyled would have been a web-only fix.
   */
  const [closeHovered, setCloseHovered] = useState(false);
  const [hideHovered, setHideHovered] = useState(false);

  const styles = StyleSheet.create({
    /**
     * ⚠️ 20 — THE REACT DIALOG FAMILY'S OWN PADDING, NOT THE 16 THIS FILE
     * MEASURED OFF THE BLADE. `.tasks-prompt-dialog` is `padding: 1rem` and
     * this panel drew exactly that until 2026-09-17, when the user ruled on
     * the discrepancy the round-4a screenshots surfaced: the React dialogs
     * are roomier than the partials they replace, that roominess is KEPT as
     * the house pattern, and the one member that disagreed is brought UP to
     * it rather than the other three brought down. `ConfirmDialog.tsx`,
     * `PromptDialog.tsx` and `BlockRepeatDialog.tsx` all say 20; this file
     * was the only dialog in the set that did not.
     *
     * Restoring the Blade's 16 here is the option that was considered and
     * REFUSED, by the user, on that date — not an oversight to be tidied up
     * by a later reading of the stylesheet. Pinned by
     * `EventDetailDialog.test.tsx`'s own "the box" describe.
     */
    dialog: {
      padding: 20,
      backgroundColor: tokens.surface,
    },
    // `.tasks-prompt-head` — `margin-bottom: .7rem`.
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 11.2,
    },
    /**
     * ⚠️ `.tasks-prompt-note`'s OWN `.8rem` WHEN THERE IS NO `when` LINE, AND
     * THAT IS THE COLLAPSE RULE RESTATED RATHER THAN A ROUNDING. The reference
     * draws that paragraph on every state, empty included: an empty block with
     * no height, padding or border collapses its own two margins together, and
     * the result then collapses with the head's `.7rem` to the larger of the
     * two. Flex children do not collapse margins at all, so a `when`-less
     * loading state that simply left the paragraph out would sit 1.6px tight.
     */
    headAlone: {
      marginBottom: 12.8,
    },
    /**
     * ⚠️ 17/24/700 — THE FAMILY'S OWN TITLE, AND THE SAME 2026-09-17 RULING
     * `dialog`'s note above records. This drew 16/21.6, which is
     * `.tasks-prompt-title`'s `1rem` at its own 1.35 line height; the other
     * three dialogs draw 17/24 and this one is brought up to them, not they
     * down to it. The type scale of the LABELS below is untouched by that
     * ruling and stays measured — this is the head's box, not the panel's
     * typography.
     */
    title: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 17,
      lineHeight: 24,
      fontWeight: 700,
      color: tokens.ink,
    },
    /**
     * `.tasks-prompt-close` — at the family's square hit box, not the Blade
     * rule's padding-only rectangle.
     *
     * ⚠️ 32×32 AT RADIUS 8, THE SAME 2026-09-17 RULING AS `dialog` AND
     * `title` ABOVE. This drew `paddingBlock: 3.2 / paddingInline: 5.6 /
     * borderRadius: 6` — `.tasks-prompt-close`'s own `.2rem .35rem` measured
     * — which is roughly 20×26 of target and made this the one ✕ in the
     * product smaller than the three beside it. `ConfirmDialog.tsx`,
     * `PromptDialog.tsx` and `BlockRepeatDialog.tsx` each draw a 32×32 box at
     * radius 8, so that is what this draws.
     *
     * The glyph is now centred BY the box rather than by its own padding,
     * which is why the two alignment properties appear with the change: a
     * padding-sized control has no spare room to centre anything in.
     *
     * `flexGrow`/`flexShrink` stay. This head has no `justifyContent` of its
     * own — the title takes the slack — so the ✕ has to say out loud that it
     * is not the thing to squeeze.
     */
    close: {
      flexGrow: 0,
      flexShrink: 0,
      width: 32,
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
    },
    closeHovered: {
      backgroundColor: tokens['surface-2'],
    },
    closeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 14.4,
      lineHeight: 20,
      color: tokens.muted,
    },
    closeGlyphHovered: {
      color: tokens.ink,
    },
    // `.tasks-prompt-note` — the one line for when / all day / which calendar.
    when: {
      marginBottom: 12.8,
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      lineHeight: 17,
      color: tokens.faint,
    },
    // `.tasks-event-detail` — scrolled rather than grown; see `bodyMaxHeight`.
    body: {
      marginBottom: 16,
    },
    bodyContent: {
      minWidth: '100%',
      gap: 14.4,
    },
    section: {
      gap: 3.2,
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 16,
      fontWeight: 600,
      letterSpacing: 0.46,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    value: {
      fontFamily: tokens['font-sans'],
      fontSize: 14.08,
      lineHeight: 21.1,
      color: tokens.ink,
    },
    // `.tasks-event-hidden-note` — hiding is not removing, said on the panel.
    hiddenNote: {
      paddingBlock: 7.2,
      paddingInline: 9.6,
      borderRadius: 6,
      backgroundColor: tokens['surface-2'],
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.7,
      color: tokens['ink-soft'],
    },
    // `.tasks-event-call` — `align-self: flex-start`, so the press box is the
    // word and not the column.
    call: {
      alignSelf: 'flex-start',
    },
    callText: {
      fontFamily: tokens['font-sans'],
      fontSize: 14.08,
      lineHeight: 21.1,
      fontWeight: 600,
      color: tokens.accent,
    },
    list: {
      gap: 4,
    },
    // `.tasks-event-guest` — the name left, the reply right, because "who has
    // not answered" is the question a guest list is opened with.
    guest: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: 9.6,
    },
    guestName: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 14.08,
      lineHeight: 21.1,
      color: tokens.ink,
    },
    guestYou: {
      fontWeight: 600,
    },
    guestOptional: {
      fontSize: 12.48,
      color: tokens.faint,
    },
    guestReply: {
      flexGrow: 0,
      flexShrink: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      lineHeight: 18.2,
      color: tokens.faint,
    },
    // ⚠️ ONLY THE TWO ANSWERS WORTH A COLOUR. "Coming" and "Not coming" are
    // facts somebody stated; "Maybe" and "No reply yet" are the absence of one,
    // and colouring those would make a list of people who have not read their
    // email look like a list of problems.
    guestAccepted: {
      color: tokens.forest,
    },
    guestDeclined: {
      color: tokens.brick,
    },
    guestsMore: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.7,
      color: tokens.faint,
    },
    file: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 6.4,
    },
    fileIcon: {
      color: tokens.faint,
    },
    fileLink: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
    },
    fileLinkText: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 14.08,
      lineHeight: 21.1,
      color: tokens.accent,
    },
    // `.tasks-event-foot` — apart, not stacked, and a hairline above because
    // the box over it scrolls: a cut with nothing under it reads as a rendering
    // fault rather than as "there is more up there".
    foot: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      paddingTop: 12.8,
      borderTopWidth: 1,
      borderTopColor: tokens.line,
    },
    // `.tasks-event-act` — one shape for what the reference draws as a button
    // and an anchor, so the sizing is stated rather than inherited from either.
    act: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      paddingBlock: 6.72,
      paddingInline: 12,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
      borderRadius: 999,
    },
    actText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 15.7,
      fontWeight: 600,
    },
    actDisabled: {
      opacity: 0.55,
    },
    // `.is-quiet` — reversible from the same control a moment later, so it
    // needs to be reachable rather than prominent.
    quiet: {
      color: tokens.muted,
    },
    quietHovered: {
      backgroundColor: tokens['surface-2'],
    },
    quietText: {
      color: tokens.muted,
    },
    quietTextHovered: {
      color: tokens.ink,
    },
    // `.is-out` — outlined, not filled. A filled control is what this product
    // uses for the act a dialog was opened to perform; the act here is READING,
    // and this is the door out.
    out: {
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
    },
    outHovered: {
      backgroundColor: tokens['surface-2'],
    },
    outText: {
      color: tokens.ink,
    },
    // `.tasks-event-act-away` — faint on purpose: it is a promise about what
    // the press does, not a second label.
    away: {
      color: tokens.faint,
    },
  });

  const id = (suffix: string): string | undefined =>
    props.testID === undefined ? undefined : `${props.testID}-${suffix}`;

  /**
   * One labelled section. Drawn only where its caller decided there was
   * something in it — this helper never asks.
   */
  const section = (key: string, label: string, body: React.ReactNode): React.ReactElement => (
    <View key={key} style={styles.section} testID={id(`section-${key}`)}>
      <Text role="heading" aria-level={3} style={styles.label}>
        {label}
      </Text>
      {body}
    </View>
  );

  const blocks: React.ReactElement[] = [];

  if (content !== null) {
    if (content.hiddenNote !== null) {
      blocks.push(
        <Text key="hidden-note" style={styles.hiddenNote} testID={id('hidden-note')}>
          {content.hiddenNote}
        </Text>
      );
    }

    if (content.organizer !== '') {
      blocks.push(
        section(
          'organiser',
          props.labels.organiser,
          <Text style={styles.value} testID={id('organiser')}>
            {content.organizer}
          </Text>
        )
      );
    }

    if (content.location !== '') {
      blocks.push(
        section(
          'where',
          props.labels.where,
          <Text style={styles.value} testID={id('where')}>
            {content.location}
          </Text>
        )
      );
    }

    if (content.conferenceUrl !== '') {
      blocks.push(
        <Pressable
          key="call"
          href={content.conferenceUrl}
          hrefAttrs={{ target: '_blank', rel: 'noopener noreferrer' }}
          style={styles.call}
          testID={id('call')}
        >
          <Text style={styles.callText}>{props.labels.call}</Text>
        </Pressable>
      );
    }

    if (content.description !== '') {
      blocks.push(
        section(
          'notes',
          props.labels.notes,
          // See this file's own docblock: the newlines survive with nothing
          // written here, on both renderers.
          <Text style={styles.value} testID={id('notes')}>
            {content.description}
          </Text>
        )
      );
    }

    if (content.guests.length > 0) {
      blocks.push(
        section(
          'guests',
          props.labels.guests,
          <View style={styles.list} role="list" testID={id('guests')}>
            {content.guests.map((guest, index) => (
              <View key={index} role="listitem" style={styles.guest}>
                <Text style={styles.guestName} testID={id(`guest-${index}`)}>
                  {guest.name}
                  {guest.self && <Text style={styles.guestYou}>{` (${props.labels.you})`}</Text>}
                  {guest.optional && <Text style={styles.guestOptional}>{` · ${props.labels.optional}`}</Text>}
                </Text>
                <Text
                  style={[
                    styles.guestReply,
                    guest.reply === 'accepted' && styles.guestAccepted,
                    guest.reply === 'declined' && styles.guestDeclined,
                  ]}
                  testID={id(`reply-${index}`)}
                >
                  {guest.replyLabel}
                </Text>
              </View>
            ))}

            {content.guestsMore !== null && (
              <View role="listitem">
                <Text style={styles.guestsMore} testID={id('guests-more')}>
                  {content.guestsMore}
                </Text>
              </View>
            )}
          </View>
        )
      );
    }

    if (content.files.length > 0) {
      blocks.push(
        section(
          'attachments',
          props.labels.attachments,
          <View style={styles.list} role="list" testID={id('files')}>
            {content.files.map((file, index) => (
              <View key={index} role="listitem" style={styles.file}>
                {props.icons.file !== null && <View style={styles.fileIcon}>{props.icons.file}</View>}
                <Pressable
                  href={file.url}
                  hrefAttrs={{ target: '_blank', rel: 'noopener noreferrer' }}
                  style={styles.fileLink}
                  testID={id(`file-${index}`)}
                >
                  <Text style={styles.fileLinkText}>{file.title}</Text>
                </Pressable>
              </View>
            ))}
          </View>
        )
      );
    }
  }

  const when = content === null ? '' : content.when;
  const googleUrl = content === null ? '' : content.googleUrl;

  return (
    <View style={styles.dialog} testID={props.testID}>
      <View style={[styles.head, when === '' && styles.headAlone]}>
        <Text id={props.titleId} role="heading" aria-level={2} style={styles.title} testID={id('title')}>
          {props.title}
        </Text>

        <Pressable
          onPress={props.onClose}
          accessibilityLabel={props.closeLabel}
          onHoverIn={() => setCloseHovered(true)}
          onHoverOut={() => setCloseHovered(false)}
          style={[styles.close, closeHovered && styles.closeHovered]}
          testID={id('close')}
        >
          <Text aria-hidden style={[styles.closeGlyph, closeHovered && styles.closeGlyphHovered]}>
            ✕
          </Text>
        </Pressable>
      </View>

      {when !== '' && (
        <Text style={styles.when} testID={id('when')}>
          {when}
        </Text>
      )}

      {blocks.length > 0 && (
        <ScrollView
          style={[styles.body, { maxHeight: props.bodyMaxHeight ?? BODY_MAX_HEIGHT }]}
          contentContainerStyle={styles.bodyContent}
          testID={id('body')}
        >
          {blocks}
        </ScrollView>
      )}

      {(props.onHide !== undefined || googleUrl !== '') && <View style={styles.foot}>
        {/*
          ⚠️ THE HIDE IS ON THE PANEL AS WELL AS ON THE ⋯ MENU, and the two post
          through one function. A reader who has just read a meeting is exactly
          the person who wants to stop being shown it; making them close the
          panel and find the menu is the step that gets skipped.
        */}
        {props.onHide !== undefined && <Pressable
          role="button"
          onPress={props.onHide}
          disabled={props.hideBusy}
          onHoverIn={() => setHideHovered(true)}
          onHoverOut={() => setHideHovered(false)}
          style={[
            styles.act,
            styles.quiet,
            hideHovered && !props.hideBusy && styles.quietHovered,
            props.hideBusy && styles.actDisabled,
          ]}
          testID={id('hide')}
        >
          {props.icons.hide !== null && props.icons.hide}
          <Text
            style={[styles.actText, styles.quietText, hideHovered && !props.hideBusy && styles.quietTextHovered]}
          >
            {props.hideLabel}
          </Text>
        </Pressable>}

        {/*
          ⚠️ ABSENT RATHER THAN STOOD DOWN WHERE THERE IS NOWHERE TO GO. A
          calendar shared as free/busy publishes no per-event address, and a
          greyed link is a promise the meeting never made.
        */}
        {googleUrl !== '' && (
          <Pressable
            href={props.onOpenGoogle === undefined ? googleUrl : undefined}
            hrefAttrs={props.onOpenGoogle === undefined ? { target: '_blank', rel: 'noopener noreferrer' } : undefined}
            onPress={props.onOpenGoogle}
            style={(state) => [styles.act, styles.out, state.hovered && styles.outHovered]}
            testID={id('google')}
          >
            {props.icons.google !== null && props.icons.google}
            <Text style={[styles.actText, styles.outText]}>{props.labels.openGoogle}</Text>
            {props.icons.away !== null && <View style={styles.away}>{props.icons.away}</View>}
          </Pressable>
        )}
      </View>}
    </View>
  );
}
