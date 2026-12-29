/**
 * "Nothing was shared." — the container behind
 * `resources/js/ui/auth/AppDeclinedView`.
 *
 * ⚠️ NO FORM, NO TRANSPORT, NOTHING TO PRESS. `AppSignInController::decide()`
 * already spent the handoff before this page is ever reached
 * (`AppHandoff::forget()`), so there is nothing left here to submit or to
 * cancel — one sentence and the card's own foot.
 *
 * ⚠️ `useDocumentTitle` FOR THE SAME REASON EVERY OTHER SCREEN ON THIS HOST
 * CARRIES IT — see `Login.tsx`'s header. This page is usually a full load
 * (the confirm page's refusal is a same-host 302), but nothing here assumes
 * that.
 */

import React from 'react';

import { AppDeclinedView } from '@piju/ui/components/auth/index';
import { CardFoot } from '../../guest/CardFoot';
import { LanguageWays, type Language } from '../../guest/LanguageWays';
import { useDocumentTitle } from '../../guest/useDocumentTitle';

interface Props {
  title: string;
  lead: string;
  brand: { name: string; markSrc: string };
  /** `__('auth.app_declined_body')`. */
  body: string;
  labels: {
    language: string;
  };
  foot: { notice: string; holder: string; href: string };
  status: string | null;
  langs: Language[];
}

export default function AppDeclined(props: Props): React.ReactElement {
  useDocumentTitle(`${props.title} · ${props.brand.name}`);

  const below = <CardFoot foot={props.foot} />;

  return (
    <AppDeclinedView
      markSrc={props.brand.markSrc}
      brandName={props.brand.name}
      lead={props.lead}
      body={props.body}
      notice={props.status}
      below={below}
      languages={<LanguageWays languages={props.langs} ariaLabel={props.labels.language} />}
    />
  );
}
