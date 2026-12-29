/**
 * An invitation opened by somebody who is not signed in —
 * `resources/views/auth/join.blade.php`'s body, as a Tier A view.
 *
 * ⚠️ ONE OF FOUR SENTENCES, DECIDED SERVER-SIDE. The Blade template branched
 * on `$invitation === null` / `->accepted` / `->expired` / neither; the
 * controller now does that branching once and hands this file a single
 * composed `body` string (plan §4: every sentence on these screens is a prop
 * built with `__()`). This view draws whichever one arrived and does not know
 * which case it is.
 *
 * ⚠️ `signIn` IS A NODE, NOT A LABEL-AND-HREF PAIR, AND THAT IS NOT A STYLE
 * CHOICE. `auth/join.blade.php`'s own control is `<a class="uk-button
 * uk-button-primary" href="{{ route('login') }}">` — a real link, because
 * `/join/{token}` is usually served on the APPLICATION host (it is not on
 * `config('piju.auth_paths')`) while `/login` is the sign-in host's own path;
 * a `<Link>` here would be exactly the cross-host visit plan §3.6 refuses.
 * `@piju/ui`'s `Pressable` forwards no `href` at all, so a real anchor has no
 * Tier A form — the container builds it and hands it down, the same shape
 * `AuthCard.below`/`.languages` and `SignInView.social` already take.
 *
 * ⚠️ NO `useBreakpoint()`, AND NO WIDTH LOGIC AT ALL — plan §3.5.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { AuthCard } from './AuthCard';

export interface JoinViewProps {
  markSrc: string;
  brandName: string;
  lead: string;
  /** Whichever of the four sentences applies, already composed. */
  body: string;
  /** The real `<a href="/login">` button, built by the container. `undefined` when nobody may take this link (unknown, already accepted, or expired). */
  signIn?: React.ReactNode;
  /** `session('status')`, verbatim. `null`/absent when there is none. */
  notice?: string | null;
  /** The register prompt (when offered) and the copyright line. */
  below?: React.ReactNode;
  /** `web/guest/LanguageWays`, as a finished node. */
  languages?: React.ReactNode;
}

export function JoinView(props: JoinViewProps): React.ReactElement {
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
  });

  return (
    <AuthCard
      markSrc={props.markSrc}
      brandName={props.brandName}
      lead={props.lead}
      notice={props.notice}
      below={props.below}
      languages={props.languages}
      testID="join"
    >
      <View style={styles.form}>
        <Text style={styles.body}>{props.body}</Text>

        {props.signIn}
      </View>
    </AuthCard>
  );
}
