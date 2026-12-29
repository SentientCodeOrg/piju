/**
 * Sign in — the container behind `resources/js/ui/auth/SignInView`.
 *
 * ⚠️ THIS IS THE ONLY FILE ON THE SCREEN THAT KNOWS ABOUT TRANSPORT. The form
 * is an ordinary Inertia `useForm` post (plan §3.6: the settings dialog's "not
 * `useForm`" rule was about a dialog opening over Blade pages where no Inertia
 * app exists; this is a full Inertia page). The passkey ceremony, the browser's
 * time zone, the social buttons' real `<a href>` elements and `document.title`
 * are all here or in `web/guest/`; the view takes finished words and callbacks.
 *
 * ⚠️ THE ERROR SENTENCE COMES FROM THE `errors` PAGE PROP, NOT FROM
 * `form.errors`. `useForm` starts its own bag empty and only fills it from a
 * post's `onError` — so a page that arrived as a full load carrying a session
 * bag (a non-scripted submit, a server-rendered first paint after the redirect
 * back) would draw no error at all. Inertia shares `errors` on every response,
 * flattened out of the default bag, and it is right on both paths.
 *
 * ⚠️ ONE SENTENCE, NOT A LIST. Every controller behind this host answers a
 * failure with exactly one — `auth.failed` is deliberately the same sentence
 * for "no such account" and "wrong password" — so the card draws the first and
 * `AuthCard` has no list to draw.
 *
 * ⚠️ `/register` AND `/forgot-password` ARE `<Link>`s, NOT FULL LOADS —
 * see `Register.tsx`'s own docblock for why: both are Inertia responses
 * through this same `inertia-auth` root view by the time this file exists
 * (plan §3.6: "`<Link>` is for guest screen to guest screen"). The language
 * switch stays a full load for a different reason — `<html lang>` is written
 * once, by the root view — and stays one for ever; the social buttons and the
 * copyright line stay real `<a href>` elements for the reasons `web/guest/
 * SocialWays` and `web/guest/CardFoot` already give.
 *
 * ⚠️ AND `useDocumentTitle` IS NOT DECORATION HERE. A wrong password answers
 * with a 302 the client follows in place, and a correct one with a second
 * factor lands on `/two-factor-challenge` INSIDE this same document — the tab
 * would still say "Sign in" on a page that is not it. There is no `<Head>`
 * anywhere on this host: the root view writes `<title>` and Inertia's head
 * manager can only add, never replace it.
 */

import { Link, useForm } from '@inertiajs/react';
import React, { useEffect, useState } from 'react';

import { SignInView } from '@piju/ui/components/auth/index';
import { CardFoot } from '../../guest/CardFoot';
import { LanguageWays, type Language } from '../../guest/LanguageWays';
import { SocialWays, type SocialWay } from '../../guest/SocialWays';
import { browserTimezone } from '../../guest/timezone';
import { useDocumentTitle } from '../../guest/useDocumentTitle';
import { canSignIn, signIn } from './passkeys';

interface SignInLink {
  key: string;
  label: string;
  href: string;
}

interface Props {
  title: string;
  lead: string;
  brand: { name: string; markSrc: string };
  action: string;
  email: string;
  labels: {
    email: string;
    password: string;
    reveal: string;
    hide: string;
    remember: string;
    submit: string;
    language: string;
  };
  passkey: {
    label: string;
    failed: string;
    cancelled: string;
    autostart: boolean;
    optionsUrl: string;
    loginUrl: string;
  };
  social: { orLabel: string; ways: SocialWay[] };
  links: SignInLink[];
  foot: { notice: string; holder: string; href: string };
  status: string | null;
  langs: Language[];
  errors: Record<string, string>;
}

/**
 * ⚠️ THE WIRE SHAPE IS THE BLADE FORM'S, BYTE FOR BYTE. `remember` was a
 * checkbox with `value="1"`, absent when unchecked; `$request->boolean()` reads
 * it through `FILTER_VALIDATE_BOOLEAN`, which takes `1`/`yes`/`on`/`true`
 * alike. Sending the same two strings rather than a JSON boolean means the
 * server reads exactly what it has always read — the controller and its tests
 * did not have to change for this screen to cross.
 *
 * ⚠️ NOT "FOR THE DAY THIS IS POSTED WITHOUT JAVASCRIPT", WHICH CANNOT COME.
 * There is no `<form>` and no `action` anywhere on this screen (`SignInView`'s
 * own docblock says why `role="form"` was refused), so a non-scripted submit
 * has nothing to submit to; the server render paints a card whose controls do
 * nothing until this bundle executes. That is a real cost of the crossing,
 * priced in the Phase 7 plan's §3.6/§7 — it is not a fallback this comment
 * keeps alive.
 */
interface SignInValues {
  email: string;
  password: string;
  remember: string;
  timezone: string;
  [key: string]: string;
}

// Inline style, not a class: `inertia-auth.blade.php`'s own `<style>` is the
// reset and the body's centring and nothing else, so there is no `.foot` rule
// left for this to hook. `web/guest/CardFoot` draws the enclosing `<p>` and
// the copyright line; this styles only the link above it.
//
// ⚠️ NO UNDERLINE, HERE AND IN `CardFoot`. The foot is a 12px `--faint` line
// under two full-width buttons; underlining every word in it drew a third
// band of decoration across the bottom of the card. Colour alone carries the
// affordance, on a line whose only content IS links.
const footLink: React.CSSProperties = {
  color: 'var(--accent-deep)',
  textDecoration: 'none',
};

// ⚠️ THE ONE LINK THAT LEFT THE FOOT: "Forgotten your password?" is drawn in
// the password field's own label row (`ui/auth/PasswordField`'s `action`),
// which is where somebody who cannot remember it is looking — and it is what
// leaves "Create an account" alone on the line below, reading as the one
// alternative to signing in rather than one of two afterthoughts.
const FORGOT = 'forgot';

const labelLink: React.CSSProperties = {
  color: 'var(--accent-deep)',
  textDecoration: 'none',
  font: '600 12px/1 var(--font-sans)',
};

export default function Login(props: Props): React.ReactElement {
  useDocumentTitle(`${props.title} · ${props.brand.name}`);

  const form = useForm<SignInValues>({
    email: props.email,
    password: '',
    remember: '',
    timezone: '',
  });

  const [remember, setRemember] = useState(false);
  const [passkeyReady, setPasskeyReady] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyMessage, setPasskeyMessage] = useState<string | null>(null);

  // ⚠️ THE ZONE IS READ IN AN EFFECT AND PUT STRAIGHT INTO THE FORM'S DATA.
  // `resources/js/pages/auth-timezone.js` filled a hidden input twice — on load
  // and again at submit — to beat `type="module"`'s defer; with no separate
  // script there is no race to beat, and the field stops being markup at all.
  // It never throws: an engine without `Intl`, or an extension that blanks it,
  // answers '' and the server treats that as somebody who has not set a zone.
  useEffect(() => {
    form.setData('timezone', browserTimezone());
  }, []);

  const runPasskey = (automatic: boolean): void => {
    setPasskeyBusy(true);
    setPasskeyMessage(null);

    void signIn({
      optionsUrl: props.passkey.optionsUrl,
      loginUrl: props.passkey.loginUrl,
      timezone: browserTimezone(),
      remember,
    }).then((outcome) => {
      if (outcome.ok) {
        // ⚠️ THE SERVER BUILT THIS, FROM CONFIGURATION AND THE SESSION'S OWN
        // pending intents. It is never read off the page or the query string —
        // a sign-in that redirects where the request asks is an open redirect
        // on the host that takes the password.
        window.location.href = outcome.redirect;

        return;
      }

      setPasskeyBusy(false);

      // ⚠️ AN AUTOMATIC START SAYS NOTHING WHEN IT FAILS, AND THAT IS NOT
      // LAZINESS. `NotAllowedError` is one name for two facts: on a tap it
      // means the person dismissed the sheet; on an automatic start it usually
      // means the engine wanted a gesture first — WebKit does — and telling
      // somebody who has touched nothing that they cancelled something is worse
      // than saying nothing. The button is left revealed and one tap away.
      if (automatic) return;

      setPasskeyMessage(outcome.cancelled ? props.passkey.cancelled : props.passkey.failed);
    });
  };

  // ⚠️ IN AN EFFECT, WHICH IS WHAT KEEPS THE SERVER RENDER AND THE FIRST CLIENT
  // PAINT IDENTICAL. `canSignIn()` reads `window`; asked during render it would
  // answer `false` on the server and `true` in the browser, and the button
  // would appear mid-hydration on the page the product is judged on.
  useEffect(() => {
    if (!canSignIn()) return;

    setPasskeyReady(true);

    // ⚠️ THE APP ASKED FOR THIS DOOR, SO OPEN IT. `data-passkey-autostart` was
    // set from the session by `AppSignInController::start()`, never from the
    // query string, and it crosses here as a boolean for the same reason.
    if (props.passkey.autostart) runPasskey(true);
  }, []);

  const onRemember = (next: boolean): void => {
    setRemember(next);
    form.setData('remember', next ? '1' : '');
  };

  const submit = (): void => {
    form.post(props.action, { preserveScroll: true });
  };

  const forgot = props.links.find((link) => link.key === FORGOT);
  const footLinks = props.links.filter((link) => link.key !== FORGOT);

  // ⚠️ THE CHECKBOX RIDES THE HREF, BECAUSE THE PROVIDER HOP LOSES EVERY BIT
  // OF REACT STATE. `SocialController::begin()` reads `remember` off the
  // query string of the plain GET these anchors already are; a checkbox
  // ticked on this tab has no other way to reach a callback that answers a
  // completely separate request after the browser comes back from Google or
  // Apple. Built HERE, in the Tier B container — never inside
  // `web/guest/SocialWays`, which stays a dumb list of anchors (plan §18's
  // Tier A/B split, even though this file is Tier B too: the component is
  // shared with `Register.tsx`, which draws the SAME hrefs untouched — that
  // screen has no checkbox to read, and that is deliberate, not a gap this
  // file should "fix" by adding one. See `web/guest/SocialWays`'s own
  // docblock for the rule.
  //
  // ⚠️ AND THE FIRST PAINT MUST MATCH THE SERVER'S. `remember` starts `false`
  // — see `useState` above — so this is the untouched `props.social.ways`
  // until a tick changes it, which can only happen after hydration.
  //
  // ⚠️ NO BASE ARGUMENT ON `new URL()`, AND NEVER ADD ONE BACK. `way.href` is
  // built by `route('social.redirect', …)` on the server, which is always an
  // absolute URL — `new URL(way.href)` is therefore byte-identical to
  // `new URL(way.href, window.location.href)` and touches `window` not at
  // all, which is what makes it safe to call during RENDER. `canSignIn()`
  // twenty lines up needed an effect instead, with its own ⚠️, because it
  // reads `window` for a real answer and an SSR throw here looks like
  // success — `ssr.tsx`'s own header says so: 500 on the response, then a
  // silent client fallback. `remember` starting `false` (so SSR never enters
  // this branch today) would have been a weaker guarantee than "cannot
  // throw"; dropping the base argument buys the stronger one for free.
  const socialWays: SocialWay[] = remember
    ? props.social.ways.map((way) => {
        const href = new URL(way.href);
        href.searchParams.set('remember', '1');

        return { ...way, href: href.toString() };
      })
    : props.social.ways;

  const below = (
    <CardFoot
      above={footLinks.map((link, index) => (
        <React.Fragment key={link.key}>
          {index > 0 && <span aria-hidden="true">{' · '}</span>}
          <Link href={link.href} style={footLink}>
            {link.label}
          </Link>
        </React.Fragment>
      ))}
      foot={props.foot}
    />
  );

  return (
    <SignInView
      markSrc={props.brand.markSrc}
      brandName={props.brand.name}
      lead={props.lead}
      labels={props.labels}
      email={props.email}
      remember={remember}
      busy={form.processing}
      error={Object.values(props.errors)[0] ?? null}
      notice={props.status}
      onEmail={(next) => form.setData('email', next)}
      onPassword={(next) => form.setData('password', next)}
      onRemember={onRemember}
      onSubmit={submit}
      passkey={
        passkeyReady
          ? {
              label: props.passkey.label,
              message: passkeyMessage,
              busy: passkeyBusy,
              onPress: () => runPasskey(false),
            }
          : null
      }
      passwordAction={
        forgot === undefined ? undefined : (
          <Link href={forgot.href} style={labelLink}>
            {forgot.label}
          </Link>
        )
      }
      social={<SocialWays ways={socialWays} orLabel={props.social.orLabel} />}
      below={below}
      languages={<LanguageWays languages={props.langs} ariaLabel={props.labels.language} />}
    />
  );
}
