/**
 * The second factor — the container behind `resources/js/ui/auth/TwoFactorView`.
 *
 * ⚠️ FOUR POSTS, FOUR FORMS, AND THAT IS THE BLADE'S OWN SHAPE. The code form
 * and the recovery form both go to `/two-factor-challenge` and each carries its
 * OWN `trust_device` — a checkbox in one is not submitted by the other, and "my
 * phone is in a river" is exactly when somebody wants this laptop to stop
 * asking. "Email me a code" and "sign in as somebody else" are posts because
 * both change something on the server and neither may be a GET.
 *
 * ⚠️ `trust_device` SUBMITS THE WORD `yes`, NEVER `1`, AND THAT IS NOT
 * ARBITRARY. This page must carry no value that is the person's id, and
 * `TwoFactorChallengeTest::test_the_challenge_page_names_nobody` enforces it by
 * searching the response for `value="<id>"` — which the Blade's own checkbox
 * matched for user 1 the moment it read `value="1"`. Keeping the wire value a
 * word rather than a digit means `$request->boolean()` reads exactly the bytes
 * it has always read (`FILTER_VALIDATE_BOOLEAN` takes yes/on/true/1 alike) and
 * the invariant survives the port instead of being re-argued.
 *
 * ⚠️ THE ERROR SENTENCE IS THE `errors` PAGE PROP — see `Login.tsx`'s header
 * for why `form.errors` is the wrong bag on a page that can arrive as a full
 * load. All three failures here (`security.code_invalid`, `security.
 * code_too_many`, `auth.throttle`) come back under the same `code` key, and the
 * card draws one line.
 *
 * ⚠️ AND THE TAB HAS TO BE CORRECTED HERE. This screen is usually reached by a
 * 302 the Inertia client follows INSIDE the document `/login` rendered, so
 * `<title>` still says "Sign in" until `useDocumentTitle` runs. There is no
 * `<Head>` on this host: the root view writes the title and Inertia's head
 * manager can only add to it.
 */

import { useForm } from '@inertiajs/react';
import React, { useEffect, useState } from 'react';

import { TwoFactorView } from '@piju/ui/components/auth/index';
import { CardFoot } from '../../guest/CardFoot';
import { LanguageWays, type Language } from '../../guest/LanguageWays';
import { browserTimezone } from '../../guest/timezone';
import { useDocumentTitle } from '../../guest/useDocumentTitle';

interface Props {
  title: string;
  lead: string;
  brand: { name: string; markSrc: string };
  action: string;
  emailAction: string;
  cancelAction: string;
  labels: {
    code: string;
    codePlaceholder: string;
    trustDevice: string;
    submit: string;
    cancel: string;
    useRecovery: string;
    recovery: string;
    recoveryPlaceholder: string;
    language: string;
  };
  /** Already composed, with the MASKED address in it. `null` when email is not a method here. */
  sendCode: string | null;
  recoveryOffered: boolean;
  foot: { notice: string; holder: string; href: string };
  status: string | null;
  langs: Language[];
  errors: Record<string, string>;
}

interface ChallengeValues {
  code: string;
  recovery: string;
  trust_device: string;
  timezone: string;
  [key: string]: string;
}

export default function TwoFactorChallenge(props: Props): React.ReactElement {
  useDocumentTitle(`${props.title} · ${props.brand.name}`);

  // ⚠️ TWO FORMS, NOT ONE WITH A FLAG. `recovery` decides which verifier the
  // controller reaches for, and a recovery code posted without it must fail
  // rather than fall through to the recovery check by accident — which is what
  // `TwoFactorChallengeTest::test_a_recovery_code_is_only_accepted_where_it_is_offered`
  // pins. Two `useForm`s keep the two answers from ever sharing a field.
  const code = useForm<ChallengeValues>({ code: '', recovery: '', trust_device: '', timezone: '' });
  const recoveryForm = useForm<ChallengeValues>({ code: '', recovery: '1', trust_device: '', timezone: '' });
  const mail = useForm({});
  const cancel = useForm({});

  const [trustDevice, setTrustDevice] = useState(false);
  const [recoveryTrustDevice, setRecoveryTrustDevice] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);

  // The browser's own zone, on both forms — this is a sign-in, and a reader
  // with a second factor would otherwise be the one person it is never learnt
  // from. See `App\Support\BrowserTimezone` and `web/guest/timezone.ts`.
  useEffect(() => {
    const zone = browserTimezone();

    code.setData('timezone', zone);
    recoveryForm.setData('timezone', zone);
  }, []);

  const below = <CardFoot foot={props.foot} />;

  return (
    <TwoFactorView
      markSrc={props.brand.markSrc}
      brandName={props.brand.name}
      lead={props.lead}
      labels={props.labels}
      trustDevice={trustDevice}
      busy={code.processing}
      error={Object.values(props.errors)[0] ?? null}
      notice={props.status}
      onCode={(next) => code.setData('code', next)}
      onTrustDevice={(next) => {
        setTrustDevice(next);
        code.setData('trust_device', next ? 'yes' : '');
      }}
      onSubmit={() => code.post(props.action, { preserveScroll: true })}
      onCancel={() => cancel.post(props.cancelAction)}
      cancelBusy={cancel.processing}
      sendCode={
        props.sendCode === null
          ? null
          : {
              label: props.sendCode,
              busy: mail.processing,
              onPress: () => mail.post(props.emailAction, { preserveScroll: true }),
            }
      }
      recovery={
        props.recoveryOffered
          ? {
              open: recoveryOpen,
              onToggle: () => setRecoveryOpen((was) => !was),
              trustDevice: recoveryTrustDevice,
              busy: recoveryForm.processing,
              onCode: (next) => recoveryForm.setData('code', next),
              onTrustDevice: (next) => {
                setRecoveryTrustDevice(next);
                recoveryForm.setData('trust_device', next ? 'yes' : '');
              },
              onSubmit: () => recoveryForm.post(props.action, { preserveScroll: true }),
            }
          : null
      }
      below={below}
      languages={<LanguageWays languages={props.langs} ariaLabel={props.labels.language} />}
    />
  );
}
