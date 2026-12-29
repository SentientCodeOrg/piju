/**
 * The ninth guest screen — confirming the address a signup typed. Plan §3.3:
 * same `AuthCard`, same `RendersGuestScreen`, Tier A view + web container,
 * every sentence built by the controller with `__()`.
 *
 * ⚠️ ONE SENTENCE, ALREADY COMPOSED, LIKE `JoinView.body`. The controller
 * decides between `auth.verify_sent_to` and `auth.verify_wall_body` — the
 * ordinary case and the one past the deadline — and interpolates `:email`/
 * `:days` itself; this view draws whichever `body` string arrived and does
 * not know which case it is.
 *
 * ⚠️ `changeAddress` AND `back` ARE NODES, NOT LABEL-AND-HREF PAIRS, FOR THE
 * SAME REASON `JoinView.signIn` IS ONE. `@piju/ui`'s `Pressable` forwards no
 * `href` at all, and `changeAddress` crosses to the APPLICATION host besides
 * (`/account/profile` is not one of this host's own paths) — so neither has a
 * Tier A form, and the container builds both as real `<a href>` elements and
 * hands down the finished tree. See `SignInView`'s own docblock for the
 * primitive-level reason this is true of every link on this host.
 *
 * ⚠️ NO `useBreakpoint()`, AND NO WIDTH LOGIC AT ALL — plan §3.5: the guest
 * tree paints one column at every width.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { AuthButton } from './AuthButton';
import { AuthCard } from './AuthCard';

export interface VerifyEmailLabels {
  resend: string;
}

export interface VerifyEmailViewProps {
  markSrc: string;
  brandName: string;
  lead: string;
  /** `auth.verify_sent_to` or `auth.verify_wall_body`, already composed. */
  body: string;
  labels: VerifyEmailLabels;
  busy: boolean;
  /**
   * Whether to draw the resend button at all. Defaults to `true` so every
   * existing caller that never passed this keeps drawing it; the container
   * hands down `false` for a guest, who has no account for `POST
   * /verify-email/resend` — `auth`-only — to resend anything to. Posting it
   * anyway used to bounce a guest to `/login` with no explanation.
   */
  showResend?: boolean;
  /** One sentence, built by the controller from `EmailConfirmationOutcome`. `null`/absent when nothing failed. */
  error?: string | null;
  /** `session('status')` — `auth.verify_done` or `auth.verify_resent`. `null`/absent when there is none. */
  notice?: string | null;
  onResend: () => void;
  /** The "Change the address" link, built by the container. `undefined` for a screen with nowhere to send it. */
  changeAddress?: React.ReactNode;
  /** The "Back to sign in" link, built by the container. */
  back?: React.ReactNode;
  /** The copyright line under the card. */
  below?: React.ReactNode;
  /** `web/guest/LanguageWays`, as a finished node. */
  languages?: React.ReactNode;
}

export function VerifyEmailView(props: VerifyEmailViewProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    form: {
      gap: 16,
    },
    body: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19,
      color: tokens.muted,
    },
    links: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 14,
    },
  });

  return (
    <AuthCard
      markSrc={props.markSrc}
      brandName={props.brandName}
      lead={props.lead}
      error={props.error}
      notice={props.notice}
      below={props.below}
      languages={props.languages}
      testID="verify-email"
    >
      <View style={styles.form}>
        <Text style={styles.body}>{props.body}</Text>

        {props.showResend !== false && (
          <AuthButton
            label={props.labels.resend}
            busy={props.busy}
            onPress={props.onResend}
            testID="verify-email-resend"
          />
        )}

        {(props.changeAddress !== undefined || props.back !== undefined) && (
          <View style={styles.links}>
            {props.changeAddress}
            {props.back}
          </View>
        )}
      </View>
    </AuthCard>
  );
}
