/**
 * "An app is asking to connect to your account." —
 * `resources/views/auth/app-confirm.blade.php`'s body, as a Tier A view.
 *
 * ⚠️ THE ACCOUNT IS NAMED AND THE APP IS NOT. Nothing in the request this page
 * answers proves anything about which app started it — the `code_challenge`
 * arrived in a query string and any application on the device may claim
 * `piju://` — so a name here would be a name the caller chose, printed by us,
 * which reads as the product vouching for it. `accountLine` is composed
 * server-side (`__('auth.app_confirm_account', ['name' => …])`) with whichever
 * of the account's name or email is non-empty; this file draws it as one
 * sentence and has no name of its own to build.
 *
 * ⚠️ THE TWO ANSWERS ARE NOT DRAWN EQUALLY. `auth/layout.blade.php`'s default
 * `<button>` is a filled accent bar; the Blade template overrode ONLY the
 * refusal with a transparent, outlined look. `allow`/`deny` below are the
 * same two treatments, not a shared "two buttons" style.
 *
 * ⚠️ TWO `useForm`s IN THE CONTAINER, ONE ACTION. Both submit to
 * `route('login.app.decide')`; which one fires decides the `decision` field's
 * value, the same way `TwoFactorChallenge.tsx`'s four posts are four separate
 * forms rather than one with a flag.
 *
 * ⚠️ THE ACCOUNT LINE IS ITS OWN BOX, NOT `AuthCard`'s `notice` SLOT. That
 * slot is reserved for `session('status')` (`AuthCard`'s own docblock), which
 * this page could carry at the same time as the account line — the Blade
 * template's own `.notice` class happened to draw both a session notice AND
 * this sentence, on different pages, and conflating the two here would lose
 * whichever one occupied the shared slot second.
 *
 * ⚠️ NO `useBreakpoint()`, AND NO WIDTH LOGIC AT ALL — plan §3.5, and see
 * `SignInView.tsx`'s header for the reasoning in full.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { AuthButton } from './AuthButton';
import { AuthCard } from './AuthCard';
import { CheckRow } from './CheckRow';

export interface AppConfirmLabels {
  allow: string;
  deny: string;
}

/** The MCP consent's opt-in to the people tools. Default OFF: the caller holds the value. */
export interface AppConfirmPeople {
  label: string;
  hint: string;
  value: boolean;
  onChange: (next: boolean) => void;
}

export interface AppConfirmViewProps {
  markSrc: string;
  brandName: string;
  lead: string;
  labels: AppConfirmLabels;
  /** `__('auth.app_confirm_account', ['name' => …])`, already composed. */
  accountLine: string;
  /** `__('auth.app_confirm_grants')`. */
  grants: string;
  /** Drawn only for the MCP consent; absent for the phone's handoff. */
  people?: AppConfirmPeople;
  allowBusy: boolean;
  denyBusy: boolean;
  onAllow: () => void;
  onDeny: () => void;
  /** `session('status')`, verbatim. `null`/absent when there is none. */
  notice?: string | null;
  /** The screen's own foot sentence, plus the copyright line. */
  below?: React.ReactNode;
  /** `web/guest/LanguageWays`, as a finished node. */
  languages?: React.ReactNode;
}

export function AppConfirmView(props: AppConfirmViewProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    form: {
      gap: 16,
    },
    account: {
      marginBottom: 18,
      paddingBlock: 11,
      paddingInline: 13,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.forest,
      borderRadius: 10,
      backgroundColor: tokens['forest-tint'],
    },
    accountText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19,
      color: tokens['forest-ink'],
    },
    grants: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19,
      color: tokens.muted,
      marginBottom: 2,
    },
    // ⚠️ NO HOVER STYLE FOR THIS BUTTON. `auth/app-confirm.blade.php` drew
    // "Deny" with an INLINE `style="background: transparent; color:
    // var(--muted); border: 1px solid var(--line)"`, which an inline style
    // attribute always beats — even under `:hover` — any external stylesheet
    // rule lacking `!important`, `auth/layout.blade.php`'s own `button:hover
    // { background: var(--accent-deep); }` included. The Blade twin's own
    // background, colour and border therefore never actually changed on
    // hover; there is nothing to restate.
    deny: {
      alignItems: 'center',
      justifyContent: 'center',
      height: 44,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: 'transparent',
    },
    denyText: {
      fontFamily: tokens['font-sans'],
      fontSize: 15,
      fontWeight: 600,
      lineHeight: 20,
      color: tokens.muted,
    },
    people: {
      gap: 6,
      marginBottom: 12,
    },
    dim: {
      opacity: 0.55,
    },
  });

  return (
    <AuthCard
      markSrc={props.markSrc}
      brandName={props.brandName}
      lead={props.lead}
      notice={props.notice}
      below={props.below}
      languages={props.languages}
      testID="app-confirm"
    >
      <View style={styles.account} testID="app-confirm-account">
        <Text style={styles.accountText}>{props.accountLine}</Text>
      </View>

      <Text style={styles.grants}>{props.grants}</Text>

      {props.people !== undefined && (
        <View style={styles.people}>
          <CheckRow
            label={props.people.label}
            value={props.people.value}
            onChange={props.people.onChange}
            disabled={props.allowBusy || props.denyBusy}
            testID="app-confirm-people"
          />
          <Text style={styles.grants}>{props.people.hint}</Text>
        </View>
      )}

      <View style={styles.form}>
        <AuthButton
          label={props.labels.allow}
          busy={props.allowBusy || props.denyBusy}
          onPress={props.onAllow}
          testID="app-confirm-allow"
        />

        <Pressable
          onPress={props.onDeny}
          disabled={props.allowBusy || props.denyBusy}
          accessibilityLabel={props.labels.deny}
          style={[styles.deny, (props.allowBusy || props.denyBusy) && styles.dim]}
          testID="app-confirm-deny"
        >
          <Text style={styles.denyText}>{props.labels.deny}</Text>
        </Pressable>
      </View>
    </AuthCard>
  );
}
