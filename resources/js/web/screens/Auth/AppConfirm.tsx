/**
 * "An app is asking to connect to your account." — the container behind
 * `resources/js/ui/auth/AppConfirmView`.
 *
 * ⚠️ TWO `useForm`s, ONE ACTION, NO FIELD BUT `decision`. `AppSignInController
 * ::decide()` reads `$request->input('decision') !== 'allow'` as its whole
 * refusal test, so "allow" and "deny" are two separate posts to the identical
 * URL rather than one form with a hidden flag — the same reasoning
 * `TwoFactorChallenge.tsx`'s header gives for its own four forms.
 *
 * ⚠️ THREE ANSWERS, THIS FILE SEES NONE OF THEM. `decide()` either lands on
 * `/login/app/declined` (a 302 to another screen on this host), or on
 * `Inertia::location()`'s 409 whose `X-Inertia-Location` is `piju://auth?
 * code=…` — which the Inertia client turns into `window.location.href = …`,
 * a real navigation this component is unmounted before it could react to. Two
 * `busy` flags are the only local state this file keeps.
 *
 * ⚠️ AND `useDocumentTitle` MATTERS HERE FOR THE SAME REASON `Login.tsx`'s
 * header gives: there is no `<Head>` anywhere on this host, so a screen that
 * is ever reached by an in-document Inertia visit (rather than only a full
 * load) has to correct the tab itself.
 */

import { useForm } from '@inertiajs/react';
import React, { useState } from 'react';

import { AppConfirmView } from '@piju/ui/components/auth/index';
import { CardFoot } from '../../guest/CardFoot';
import { LanguageWays, type Language } from '../../guest/LanguageWays';
import { useDocumentTitle } from '../../guest/useDocumentTitle';

interface Props {
  title: string;
  lead: string;
  brand: { name: string; markSrc: string };
  action: string;
  /** `__('auth.app_confirm_account', ['name' => …])`, already composed. */
  accountLine: string;
  grants: string;
  labels: {
    allow: string;
    deny: string;
    language: string;
  };
  /** `__('auth.app_confirm_foot')` — this screen's own sentence, not the copyright line. */
  note: string;
  /** The MCP consent's opt-in (label and hint); absent on the phone's handoff. */
  people?: { label: string; hint: string };
  foot: { notice: string; holder: string; href: string };
  status: string | null;
  langs: Language[];
}

export default function AppConfirm(props: Props): React.ReactElement {
  useDocumentTitle(`${props.title} · ${props.brand.name}`);

  // ⚠️ DEFAULT OFF, and it rides the allow post only when the page offered it.
  const allow = useForm({ decision: 'allow', people: false });
  const [people, setPeople] = useState(false);
  const deny = useForm({ decision: 'deny' });

  const below = <CardFoot above={props.note} foot={props.foot} />;

  return (
    <AppConfirmView
      markSrc={props.brand.markSrc}
      brandName={props.brand.name}
      lead={props.lead}
      labels={props.labels}
      accountLine={props.accountLine}
      grants={props.grants}
      people={
        props.people === undefined
          ? undefined
          : {
              ...props.people,
              value: people,
              onChange: (next) => {
                setPeople(next);
                allow.setData('people', next);
              },
            }
      }
      allowBusy={allow.processing}
      denyBusy={deny.processing}
      onAllow={() => allow.post(props.action, { preserveScroll: true })}
      onDeny={() => deny.post(props.action, { preserveScroll: true })}
      notice={props.status}
      below={below}
      languages={<LanguageWays languages={props.langs} ariaLabel={props.labels.language} />}
    />
  );
}
