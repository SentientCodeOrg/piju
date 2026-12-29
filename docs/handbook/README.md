# The PiJu handbook

The rules an agent has to know, one file per scope. [AGENTS.md](../../AGENTS.md)
carries the short list every change is bound by; everything below is the detail
behind those lines, with the measurements that produced them.

> **READ THE PAGES YOUR CHANGE TOUCHES, NOT THE WHOLE HANDBOOK.** Every page
> here is loaded into a context window somebody pays for, and a two-line copy fix
> does not need the erasure rules or the deploy sequence. Match your change
> against the table, read those pages, and stop.

## By scope

| Touching | Read |
|---|---|
| A migration, a new table, a column | [schema/conventions](schema/conventions.md) · [tenancy/rls](tenancy/rls.md) · [tenancy/erasure](tenancy/erasure.md) (any column naming a person) |
| A query, a controller, a service that writes | [tenancy/writes-follow-the-row](tenancy/writes-follow-the-row.md) · [tenancy/rls](tenancy/rls.md) |
| An artisan command | [tenancy/rls](tenancy/rls.md#console-commands-read-nothing-unless-told-otherwise) · [system/scheduler](system/scheduler.md) if it is scheduled |
| Deleting a user, a workspace or their data | [tenancy/erasure](tenancy/erasure.md) |
| Anything about workspaces, seats, roles, the lens | [tenancy/model](tenancy/model.md) |
| Dates, "today", a displayed hour | [schema/time-zones](schema/time-zones.md) |
| Routes, hosts, redirects | [routing/hosts](routing/hosts.md) |
| A space URL, `space_path`, a `/spaces` route | [routing/space-addresses](routing/space-addresses.md) |
| `/p/{token}`, the public space | [routing/published-spaces](routing/published-spaces.md) |
| Sign-in, OAuth, identities, invitations | [auth/sign-in](auth/sign-in.md) |
| A view, a stylesheet, a JS entry | [frontend/assets](frontend/assets.md) · [naming/module-prefix](naming/module-prefix.md) |
| A user-visible string | [frontend/translations](frontend/translations.md) |
| A React screen, Inertia, the chrome | [frontend/react](frontend/react.md) |
| A dropdown, menu, picker or any popover | [frontend/popovers](frontend/popovers.md) |
| `/mine`'s calendar: scrolling pages, the strips, dragging across them | [frontend/calendar-scroll](frontend/calendar-scroll.md) |
| **Porting a Blade screen to React** | [frontend/react](frontend/react.md#porting-a-blade-screen-the-traps-that-have-actually-bitten) — read it BEFORE writing the port, not after a review |
| `packages/core`, the shared view-models | [frontend/core-package](frontend/core-package.md) |
| `/system/*`, a superadmin verb | [system/superadmin](system/superadmin.md) · [system/audit](system/audit.md) |
| Scheduled jobs, `/system/jobs` | [system/scheduler](system/scheduler.md) |
| The collaboration (live-editing) server, `COLLAB_*`, its deploy, kill switches | [collab/server](collab/server.md) |
| Writing or running tests | [testing/running-tests](testing/running-tests.md) · [testing/writing-tests](testing/writing-tests.md) |
| Committing, sweeping the tree, deploying | [workflow/committing](workflow/committing.md) · [workflow/deploying](workflow/deploying.md) |
| A plan with phases | [workflow/phases](workflow/phases.md) |
| Getting the thing running locally | [workflow/development](workflow/development.md) |
| Building or installing the phone app (iPhone, Pixel, simulator), Metro (simulator shows stale code), patching an Expo package | [workflow/phone-builds](workflow/phone-builds.md) |
| Building, signing, installing or releasing the desktop app | [workflow/desktop-builds](workflow/desktop-builds.md) |

## By symptom

| What you are seeing | Start at |
|---|---|
| Empty page, zero rows, a clean run that did nothing | [tenancy/rls](tenancy/rls.md) |
| `new row violates row-level security policy` | [tenancy/rls](tenancy/rls.md#three-roles-three-connections) |
| `42501`, `25P02` in a test | [testing/writing-tests](testing/writing-tests.md) |
| `40P01`, `23505`, `too many clients`, `no space left on device` | [testing/running-tests](testing/running-tests.md) |
| Hours one or two off on screen | [schema/time-zones](schema/time-zones.md) |
| `Vite manifest not found`, a missing entry | [frontend/assets](frontend/assets.md) |
| A key on screen instead of a sentence | [frontend/translations](frontend/translations.md) |
| A dropdown or menu cropped, or drawn under the next section | [frontend/popovers](frontend/popovers.md) |
| *Page not found – PiJu* on `piju.app`, a sign-in page missing a file | [routing/hosts](routing/hosts.md#wordpress-answers-the-rest-of-pijuapp) |
| "The change didn't ship" | [routing/hosts](routing/hosts.md) (service worker) · [workflow/deploying](workflow/deploying.md) |
| Work that vanished from the tree | [workflow/committing](workflow/committing.md) |
| A phone build that "takes forever", a blank dev launcher, "host unreachable", a widget saying "Please adopt containerBackground API" | [workflow/phone-builds](workflow/phone-builds.md) |

The dated design documents — why each of these decisions was taken, with the
alternatives that were refused — are indexed in [dev-docs/README.md](../README.md).
