/**
 * "Nothing was shared." — `resources/views/auth/app-declined.blade.php`'s
 * body, as a Tier A view.
 *
 * ⚠️ A PAGE RATHER THAN A REDIRECT TO THE APPLICATION, and this file draws it
 * exactly that plainly. The browser this runs in was opened BY the app, in a
 * sheet with no address bar and no history — sending it to Home would leave
 * somebody staring at a task list inside a window they cannot navigate. There
 * is nothing to press here at all: one sentence, the card's own languages and
 * copyright foot, and nothing else.
 *
 * ⚠️ NO `useBreakpoint()`, AND NO WIDTH LOGIC AT ALL — plan §3.5.
 */

import React from 'react';
import { StyleSheet, Text } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { AuthCard } from './AuthCard';

export interface AppDeclinedViewProps {
  markSrc: string;
  brandName: string;
  lead: string;
  /** `__('auth.app_declined_body')`. */
  body: string;
  /** `session('status')`, verbatim. `null`/absent when there is none. */
  notice?: string | null;
  /** The copyright line. */
  below?: React.ReactNode;
  /** `web/guest/LanguageWays`, as a finished node. */
  languages?: React.ReactNode;
}

export function AppDeclinedView(props: AppDeclinedViewProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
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
      testID="app-declined"
    >
      <Text style={styles.body}>{props.body}</Text>
    </AuthCard>
  );
}
