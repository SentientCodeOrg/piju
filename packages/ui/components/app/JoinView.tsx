/**
 * An invitation opened by somebody who is signed in — `resources/views/app/
 * join.blade.php`'s content (141 lines), as a Tier A view. The guest twin of
 * this same route (`/join/{token}` opened by nobody) is `ui/auth/JoinView`,
 * a narrow centred card; this is a work surface with the app shell around
 * it, so it is its own file rather than a forced fit into that one.
 *
 * ⚠️ TIER A. `@piju/ui` and `ui/system`'s shared `Button` only — no DOM, no
 * `className`, no `var(--token)`, no transport. Every sentence, glyph and
 * label already arrived finished; this file only decides which state to
 * draw and which callback a press fires.
 *
 * ⚠️ SIX STATES, BLADE'S OWN ORDER PLUS ONE, AND THE ORDER IS THE LOGIC:
 * `state.kind === 'unknown'` (no such invitation) → `'otherAccount'` (bound to
 * another address: names neither the workspace nor that address, and wins over
 * every state below so none of them can leak) → `'used'` (already
 * accepted — checked BEFORE `alreadyIn`, so "used" wins over "already in")
 * → `'expired'` → `'alreadyIn'` (not used, not expired, but the reader is
 * already a member) → otherwise `'offer'`. `InvitationController::
 * joinAppProps()` runs that same `@elseif` chain once, server-side, and
 * ships exactly one of these five shapes — this file never re-derives the
 * branch from `accepted`/`expired`/`alreadyIn` booleans of its own.
 *
 * ⚠️ TWO SUB-BRANCHES INSIDE THAT FIVE. `'used'` carries its own
 * `alreadyIn: boolean`: true draws `profile.join_already` and a "go home"
 * button (the commonest way to see this page is to press the link twice),
 * false draws `profile.join_used_by_somebody_else` and no button. The
 * offer's account note (`accountNote`) is `profile.join_account_note` or
 * `profile.join_account_note_bound` — the controller has already chosen
 * which, and this file draws whichever finished sentence arrived without
 * knowing which one it is.
 *
 * ⚠️ NO "DECLINE" BUTTON ON THE OFFER, AND THAT IS DELIBERATE —
 * `join.blade.php`'s own long comment, carried across: declining would have
 * to revoke the link, which is the minting admin's control and not the
 * invitee's, and a button that only navigates away, dressed as a decision,
 * tells the admin nothing. Leaving is the roster's job once they are in;
 * until then, not pressing accept is the whole of it. `state.declineNote`
 * is the sentence that says so, drawn with no button beside it.
 *
 * ⚠️ EVERY GLYPH IS `join.blade.php`'s OWN: `fa-link-slash` (unknown),
 * `fa-check` (used's dead end, and again on the offer's Accept button),
 * `fa-hourglass-end` (expired), `fa-building` (alreadyIn's empty state AND
 * the offer's own heading — two different places, the same glyph),
 * `fa-circle-info` (the offer's body note), `fa-user-shield` (the role
 * note), `fa-at` (the account note), `fa-shuffle` (the "keeps" note).
 *
 * ⚠️ BUTTON TONES FOLLOW BLADE'S OWN CLASSES, WITH ONE SUBSTITUTION THAT IS
 * NOT EXACT AND IS SAID SO HERE. `Button` covers three modifiers —
 * `.nl-btn-primary`, `.nl-btn-danger`, `.nl-btn-ghost` — and the unknown
 * state's "Your workspaces" is a BARE `nl-btn nl-btn-sm`, which is none of
 * them: `dispatch-shell.css` gives a bare `.nl-btn` no background at all and a
 * transparent border, where `.nl-btn-ghost` is `--surface` on a
 * `--line-strong` outline. Drawn `tone="ghost"` on a `.tasks-empty` card the
 * ground matches (the card is `--surface` too) and what differs is a 1px
 * outline that Blade did not draw. Raised rather than papered over, and NOT
 * fixed by adding a fourth tone to a Button every screen in the product
 * draws. The two "go home" buttons
 * `nl-btn-primary nl-btn-sm` on both "go home" buttons and the plain
 * `nl-btn nl-btn-primary` (no `-sm`) on the offer's Accept are `tone=
 * "primary"`, the offer's own at `size="md"` — `Button.tsx`'s own docblock
 * names that size "the one place a work surface draws the full-size
 * button", and this offer's submit is Blade's second such place.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button, Notice } from '../system/index';

export interface JoinUnknownState {
  kind: 'unknown';
  message: string;
  hint: string;
  seeWorkspacesLabel: string;
}

export interface JoinOtherAccountState {
  kind: 'otherAccount';
  message: string;
  hint: string;
  seeWorkspacesLabel: string;
}

export interface JoinUsedState {
  kind: 'used';
  /** See this file's own docblock — the sub-branch inside "used". */
  alreadyIn: boolean;
  message: string;
  hint: string;
  /** Present only when `alreadyIn` is true. */
  goHomeLabel?: string;
}

export interface JoinExpiredState {
  kind: 'expired';
  message: string;
  hint: string;
}

export interface JoinAlreadyInState {
  kind: 'alreadyIn';
  message: string;
  hint: string;
  goHomeLabel: string;
}

export interface JoinOfferState {
  kind: 'offer';
  tenantName: string;
  /** profile.join_body(name, role) — the role sentence already resolved server-side. */
  body: string;
  /** profile.join_role_note_{role} — resolved server-side. */
  roleNote: string;
  /** profile.join_account_note[_bound] — the controller has already chosen which. */
  accountNote: string;
  keepsNote: string;
  /** profile.join_accept(name) — resolved server-side. */
  acceptLabel: string;
  declineNote: string;
}

export type JoinState = JoinUnknownState | JoinOtherAccountState | JoinUsedState | JoinExpiredState | JoinAlreadyInState | JoinOfferState;

export interface JoinViewProps {
  state: JoinState;
  /** `$errors->first()` — the top-of-page danger note. `null` when there is none. */
  error: string | null;
  icon: (glyph: string) => React.ReactNode;
  /** Fires only from the offer's own button. */
  onAccept: () => void;
  /** Fires from the "used"+alreadyIn and the top-level `alreadyIn` states' own button. */
  onGoHome: () => void;
  /** Fires from the `unknown` and `otherAccount` states' own button. */
  onSeeWorkspaces: () => void;
  testID?: string;
}

const GLYPH = {
  unknown: 'fas fa-link-slash',
  check: 'fas fa-check',
  expired: 'fas fa-hourglass-end',
  building: 'fas fa-building',
  info: 'fas fa-circle-info',
  role: 'fas fa-user-shield',
  at: 'fas fa-at',
  keeps: 'fas fa-shuffle',
} as const;

interface DeadEndProps {
  glyph: string;
  icon: (glyph: string) => React.ReactNode;
  message: string;
  hint: string;
  /**
   * `tone` mirrors Blade's own class on each button: the unknown state's
   * "Your workspaces" is bare `nl-btn nl-btn-sm` (`'ghost'`); both "go home"
   * buttons are `nl-btn-primary nl-btn-sm` (`'primary'`).
   */
  action?: { label: string; tone: 'primary' | 'ghost'; onPress: () => void };
}

/** `.tasks-empty` (app.css:4583) — the four dead-end states' shared card. */
function DeadEnd(props: DeadEndProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    card: {
      // ⚠️ NO TOP MARGIN, THOUGH `.tasks-empty` DECLARES ONE. It is the first
      // child of `.tasks-shell--page`, which has no padding and no border, so
      // in Blade that margin collapses THROUGH the parent and out — measured,
      // the card sits flush with `.app-section`, top for top. A flex column
      // collapses nothing, so declaring it put the card 26px below where a
      // reader saw it. Same trap as the offer heading's own two margins.
      alignItems: 'center',
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: tokens['line-strong'],
      borderRadius: 14,
      paddingBlock: 41.6,
      paddingInline: 24,
      // ⚠️ NO `gap`. `.tasks-empty` is a BLOCK with `text-align: center`, and
      // its rhythm comes from each `<p>`'s own `margin-top: .8rem` — measured
      // 12.8px, glyph to message and message to hint alike. A gap here is a
      // THIRD space on top of those two margins: 4.8 + 12.8 under the glyph
      // and 4.8 alone under the message, which is the row spacing coming out
      // wrong in opposite directions in the same card.
    },
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 27.2,
      color: tokens.faint,
    },
    message: {
      fontFamily: tokens['font-sans'],
      marginTop: 12.8,
      fontSize: 14.08,
      lineHeight: 21.12,
      textAlign: 'center',
      color: tokens.muted,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      // ⚠️ MEASURED IN A BROWSER, NOT READ OFF THE CLASS. `.tasks-settings-hint`
      // says `.8rem`/`62ch`, and inside `.tasks-empty` it computes 14.08px and
      // 480px instead — the empty card has its own rule over the same class. So
      // the same class is two sizes in this one file, and the offer's notes
      // below take the other one. Re-deriving from the class name alone gives
      // the wrong number in whichever state you did not look at.
      marginTop: 12.8,
      maxWidth: 480,
      fontSize: 14.08,
      lineHeight: 21.12,
      textAlign: 'center',
      color: tokens.muted,
    },
    action: {
      // The `<a>`'s own padding is the gap; `.tasks-empty p` has no bottom
      // margin and the anchor no top one.
      marginTop: 0,
    },
  });

  return (
    <View style={styles.card} testID="join-empty">
      <Text style={styles.glyph}>{props.icon(props.glyph)}</Text>
      <Text style={styles.message} testID="join-message">
        {props.message}
      </Text>
      <Text style={styles.hint} testID="join-hint">
        {props.hint}
      </Text>
      {props.action !== undefined && (
        <View style={styles.action}>
          <Button label={props.action.label} tone={props.action.tone} onPress={props.action.onPress} testID="join-action" />
        </View>
      )}
    </View>
  );
}

export function JoinView(props: JoinViewProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    root: {
      gap: 14,
    },
    // `.tasks-team-heading` (`app.css:937`) — the offer's own `<h2>`, and every
    // number below is measured off the rendered Blade rather than guessed from
    // the markup. It is NOT a page title: it is the product's small-caps
    // section rule, `.7rem`/800/`.1em`/uppercase in `--faint`, with a hairline
    // that fills the rest of the line. Drawn as an 18px `--ink` sentence-case
    // heading it read as the page's own name and competed with the app bar's.
    heading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      // ⚠️ NOR ITS `margin-top: 1.9rem`, FOR THE SAME REASON ONE STEP OUT. The
      // `<h2>` is the first child of `.tasks-shell--page`, which has no padding
      // and no border, so in Blade that top margin COLLAPSES THROUGH the parent
      // and escapes the box entirely — the heading sits flush at the top of the
      // page, measured. A flex column has no such thing, so declaring it pushed
      // the whole page down 20px. The value is not dropped because it is wrong;
      // it is dropped because Blade never paid it here.
      marginTop: 0,
      // ⚠️ NOT `.tasks-team-heading`'s OWN `margin-bottom: .8rem`, AND THE
      // DIFFERENCE IS MARGIN COLLAPSE. In Blade's block layout that 12.8px and
      // the body note's `margin-top: 1rem` below COLLAPSE to the larger of the
      // two — 16px, which is the gap a reader actually saw. A flex column does
      // not collapse anything, so declaring both stacked them: 28.8px, and the
      // offer's first sentence sat 12px lower than Blade's while every row
      // under it inherited the same drift. The 16 lives on `bodyNote` alone.
      marginBottom: 0,
    },
    headingGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      color: tokens.faint,
    },
    headingText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      fontWeight: 800,
      letterSpacing: 1.12,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    // `.tasks-team-heading::after` — `flex: 1 1 auto`, 1px, `--line`. It is what
    // makes this a section RULE rather than a line of text, and a pseudo-element
    // has no Tier A equivalent, so it is a real node.
    headingRule: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 0,
      height: 1,
      backgroundColor: tokens.line,
    },
    // `.tasks-settings-hint.tasks-usage-note` — the offer's own body note.
    noteRow: {
      flexDirection: 'row',
      gap: 8,
      alignItems: 'flex-start',
      // `.tasks-shell--page .tasks-settings-hint` caps at `62ch`, which resolves
      // to 480px at this font. Uncapped, every sentence on this page ran the
      // full width of a 1440px window.
      maxWidth: 480,
    },
    // ⚠️ THE BODY NOTE ALONE. `.tasks-usage-note`'s `margin-top: 1rem` is that
    // ONE paragraph's, not the list's — the three `<li>` below get their rhythm
    // from `.uk-list`, which is `list`'s `gap` here. Put on the shared `noteRow`
    // it was paid four times, and the block came out 28px longer than Blade's
    // with the gaps between the terms half again too wide.
    bodyNote: {
      marginTop: 16,
    },
    noteGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.faint,
    },
    noteText: {
      flexShrink: 1,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.muted,
    },
    list: {
      // `.uk-list > :nth-child(n+2) { margin-top: 10px }` — the shipped
      // `public/assets/css/uikit.min.css`, not the 8 a guess produced.
      gap: 10,
      maxWidth: 480,
    },
    accept: {
      marginTop: 4.8,
      alignSelf: 'flex-start',
    },
    declineNote: {
      fontFamily: tokens['font-sans'],
      // `.tasks-settings-hint` again — the same 12.8/19.2/`--muted` as the notes
      // above, not a fainter, smaller footnote.
      fontSize: 12.8,
      lineHeight: 19.2,
      maxWidth: 480,
      color: tokens.muted,
    },
  });

  return (
    <View style={styles.root} testID={props.testID ?? 'join'}>
      {/* ⚠️ A PANEL, NOT A LINE OF RED TYPE. Blade drew `$errors->first()` as
          `<div class="uk-alert uk-alert-danger">` — 15px of padding on a
          `--brick-tint` ground — and the first cut of this port drew a bare
          13px `--brick-ink` `<Text>` with no background at all, so a refused
          accept came back looking like a caption. `ui/system/Notice`'s four
          tones ARE `uikit-theme.css`'s four `.uk-alert-*` token pairs, which
          is what its own docblock says it is for: a screen ported from Blade
          picks its tone by reading which class the original used. */}
      {props.error !== null && (
        <Notice tone="danger" testID="join-error">
          {props.error}
        </Notice>
      )}

      {props.state.kind === 'unknown' && (
        <DeadEnd
          icon={props.icon}
          glyph={GLYPH.unknown}
          message={props.state.message}
          hint={props.state.hint}
          action={{ label: props.state.seeWorkspacesLabel, tone: 'ghost', onPress: props.onSeeWorkspaces }}
        />
      )}

      {props.state.kind === 'otherAccount' && (
        <DeadEnd
          icon={props.icon}
          glyph={GLYPH.at}
          message={props.state.message}
          hint={props.state.hint}
          action={{ label: props.state.seeWorkspacesLabel, tone: 'ghost', onPress: props.onSeeWorkspaces }}
        />
      )}

      {props.state.kind === 'used' && (
        <DeadEnd
          icon={props.icon}
          glyph={GLYPH.check}
          message={props.state.message}
          hint={props.state.hint}
          action={
            props.state.alreadyIn && props.state.goHomeLabel !== undefined
              ? { label: props.state.goHomeLabel, tone: 'primary', onPress: props.onGoHome }
              : undefined
          }
        />
      )}

      {props.state.kind === 'expired' && (
        <DeadEnd icon={props.icon} glyph={GLYPH.expired} message={props.state.message} hint={props.state.hint} />
      )}

      {props.state.kind === 'alreadyIn' && (
        <DeadEnd
          icon={props.icon}
          glyph={GLYPH.building}
          message={props.state.message}
          hint={props.state.hint}
          action={{ label: props.state.goHomeLabel, tone: 'primary', onPress: props.onGoHome }}
        />
      )}

      {props.state.kind === 'offer' && (
        <View testID="join-offer">
          <View style={styles.heading}>
            <Text style={styles.headingGlyph}>{props.icon(GLYPH.building)}</Text>
            <Text role="heading" aria-level={2} style={styles.headingText}>
              {props.state.tenantName}
            </Text>
            <View style={styles.headingRule} />
          </View>

          <View style={[styles.noteRow, styles.bodyNote]}>
            <Text style={styles.noteGlyph}>{props.icon(GLYPH.info)}</Text>
            <Text style={styles.noteText}>{props.state.body}</Text>
          </View>

          <View style={styles.list} testID="join-terms">
            <View style={styles.noteRow}>
              <Text style={styles.noteGlyph}>{props.icon(GLYPH.role)}</Text>
              <Text style={styles.noteText}>{props.state.roleNote}</Text>
            </View>
            <View style={styles.noteRow}>
              <Text style={styles.noteGlyph}>{props.icon(GLYPH.at)}</Text>
              <Text style={styles.noteText}>{props.state.accountNote}</Text>
            </View>
            <View style={styles.noteRow}>
              <Text style={styles.noteGlyph}>{props.icon(GLYPH.keeps)}</Text>
              <Text style={styles.noteText}>{props.state.keepsNote}</Text>
            </View>
          </View>

          <View style={styles.accept}>
            <Button
              label={props.state.acceptLabel}
              icon={props.icon(GLYPH.check)}
              tone="primary"
              size="md"
              onPress={props.onAccept}
              testID="join-accept"
            />
          </View>

          {/* ⚠️ NO "DECLINE" BUTTON — see this file's own docblock. */}
          <Text style={styles.declineNote} testID="join-decline-note">
            {props.state.declineNote}
          </Text>
        </View>
      )}
    </View>
  );
}
