# Signing in

Sign-in lives on the sign-in host — see [the two hosts](../routing/hosts.md).
Joining a workspace is an invitation, never a self-service org join; see
[the tenancy model](../tenancy/model.md).

**The box takes an email address OR a username, and it is still called
`email` on the wire.** `LoginRequest::identify()` picks the column by the `@`:
a username can never hold one (`/^[A-Za-z0-9._-]+$/` is enforced at both doors
that write one), so the two namespaces cannot collide and the lookup stays a
single equality through the guard's own provider, `is_active` included. The
field name is a contract with the phone's `POST /api/v1/tokens`, with
`old('email')` and with every `withErrors(['email' => ...])` on this host —
renaming it renames all of that to say the same thing.

> ⚠️ **ONE BOX, BECAUSE THE READER SHOULD NOT HAVE TO CLASSIFY THEIR OWN
> CREDENTIAL.** A mode toggle beside the label was built and taken out again
> (0840f33, reverted): it read well and it moved the decision to the person
> least interested in making it — somebody who thinks of it as "my login", not
> as an address or a handle. WordPress has one box for the same reason. The
> cost of one box is that the server can say nothing about the SHAPE of what
> was typed, which is the rule below.

> ⚠️ **THE IDENTIFIER IS NEVER CAPITALISED AND NEVER CORRECTED.** The field
> carries `autoCapitalize="none"` and `spellCheck={false}` explicitly rather
> than leaning on `inputMode="email"`, which suppresses both as a side effect
> of the keyboard it asks for. `users.username` is matched exactly: a phone
> capitalising the first letter types `Dev` for `dev`, and the sign-in fails
> with nothing on the screen to explain it.

> ⚠️ **DO NOT PUT THE `email` VALIDATION RULE BACK.** It would refuse every
> username before the lookup ran, and it would do it with a different sentence
> from `auth.failed` — which is the one thing this form must not have, because
> "that is not an address" and "those details do not match" told apart is a way
> to ask what shape of identifier an account here has.

> ⚠️ **THE THROTTLE KEY IS TRIMMED BECAUSE THE LOOKUP IS.** ` someone` and
> `someone` open the same account; untrimmed they would be two counters, five
> attempts each, and a throttle anybody walks around with the space bar.

> ⚠️ **THE ADDRESS IS STILL MATCHED CASE-SENSITIVELY, as it always was.**
> `users.email` is stored as typed and its unique index is case-sensitive, so
> two rows differing only in case can exist; folding at the lookup would make
> one string reach whichever of them the planner returned first. Fixing that is
> a migration (a functional unique index or `citext`, plus normalising what is
> already stored), not a change to this file.

> ⚠️ **THE SENTIENT OS HANDOFF IS GONE (2026-11-19).** `/sso/{provider}/...`,
> `config/sso.php` and `App\Services\Sso` were removed when the two products
> were decoupled. Its rows are still in the database — `identities` under
> `4l1`, `ripa-network` and `redefine-food`, `sso_handoffs`,
> `tenants.sso_provider` — and open nothing: the Security tab and the unlink
> rule read only providers in `SocialProviders::all()`. Never reuse those three
> slugs for a new provider. An account that only ever had the handoff gets in
> through the password reset.

**Signing in with Google or Apple is `config/social.php`.** A provider is the
person's own consumer account, so a first arrival makes an account and a
personal workspace exactly as registration does, and joining a company is
still an invitation. Google reuses the product's ONE OAuth client
(`GOOGLE_CLIENT_ID`, the calendar's) with a second redirect URI; Apple needs a
services id and a `.p8` key, because its client secret is an ES256 JWT minted
per exchange (`AppleClientSecret`). Both live under `/login/...`, which puts
them on the sign-in host without a new `auth_paths` entry.

> ⚠️ **`identities.provider` IS ONE NAMESPACE FOR BOTH FILES.** The pair
> (provider, subject) is what a person IS here, so a slug in both would make one
> row mean two accounts. `SocialProvidersTest` fails the build if the lists ever
> intersect.

> ⚠️ **APPLE'S CALLBACK IS THE ONE CSRF-EXEMPT ENDPOINT IN THE PRODUCT, and it
> is exempt because it can be nothing else.** Asking Apple for any scope forces
> `response_mode=form_post`, and a cross-site POST carries no `SameSite=Lax`
> cookie — so that request arrives with NO SESSION: no token to check, nothing
> to check it against. It parks the posted fields under a random key for five
> minutes and 303s the browser to the GET callback, which IS a top-level
> navigation and does carry the session; every check happens there. The POST
> stays outside the `web` group: a session started there would set a cookie
> over the one holding the flow. Do not
> "fix" it by moving the session cookie to `SameSite=None`.

> ⚠️ **A VERIFIED ADDRESS ALREADY HERE ATTACHES, AND IT IS THE ONE PLACE THIS
> PRODUCT MATCHES A PERSON BY ADDRESS.** Somebody who registered with a password
> and then presses "Continue with Google" is the commonest arrival there is, and
> refusing them is a dead end. Safe for one reason you have to keep true: the
> provider VERIFIED the address, and whoever holds that mailbox can already take
> the account through a password reset — an unverified address is refused before
> the lookup, a suspended account is not a match, and the second factor is still
> asked for afterwards.

> ⚠️ **NOTHING VERIFIES THE id_token SIGNATURE, on purpose.** Every token is
> fetched by this application itself, over TLS, from the provider's own endpoint,
> in answer to a code exchange authenticated with our client credentials — the
> transport is the proof, and Google documents that case. `iss`, `aud`, `exp` and
> `nonce` ARE checked. Accepting an id_token that arrived from a BROWSER breaks
> the argument completely; `IdToken` would have to fetch JWKS first.

> There was a local-only `/dev/sign-in` bypass here while `/login` was a 503
> stub. Real sign-in landed, so the bypass was deleted — its own comment
> justified it with "there is no login page yet", and keeping an auth bypass
> whose stated reason has stopped being true is how one survives to production.

Second factors and passkeys have their own design doc:
[second factors and passkeys](../../2026-09-02-pijuapp-second-factors-and-passkeys.md).

## MCP OAuth connects ride the same doors

An agent connector's authorize request is parked in the session by flow id
(`McpOAuth`, at most five, 900 s) and every sign-in door ends with
`McpOAuth::afterSignIn()` chained LAST — phone hand-off, invitation and
publish-edit win first. The code is minted only by the consent page's CSRF POST
for the flow it names, and nothing redirects to the client before its
`redirect_uri` matched exactly. A new sign-in door must join the chain or a
connect started signed-out is lost. See
[MCP OAuth](../../2026-10-03-mcp-oauth.md).

## The shared demo account signs in in a browser only

`App\Support\Demo` (config `piju.demo`, off unless both values are set) is the
one predicate. The demo is refused at `DeviceTokens::mint()` — every desktop,
phone and MCP token passes it — and earlier, with a readable answer, at the
password grant, both consent pages (which sign the demo out and keep the held
flow) and `pane/redeem`. Mail to any demo-family address is dropped by one
`MessageSending` listener. `RefuseInDemo` refuses the account, publishing,
upload, workspace and AI routes by controller. ⚠️ **A NEW web route is
classified or the build fails**: `DemoLockdownTest` lists every web route
behind `auth` and wants each in `RefuseInDemo::MAP` or its ALLOWED list with a
reason. `piju:demo-reset` wipes and reseeds it every 30 minutes. See
[the plan](../../2026-10-08-onboarding-guide-and-demo-account.md).
