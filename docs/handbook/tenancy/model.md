# Tenancy model — tenants, workspaces, seats, roles

A tenant is the **billing subject**, and a **workspace** is what the product
calls one on screen. There is no `kind` column: one person, one team and one
company are the same shape at three plan limits, so upgrading is a plan change
rather than a data migration.

> **THE WORD ON SCREEN IS "WORKSPACE", AND IT USED TO BE "ORGANISATION".** The
> old word fitted a company and read as a lie for the individual and team plans,
> which are the same row at smaller limits. The rename went all the way through —
> classes, routes, views, CSS, JS, tests, copy — so `organisation` appearing
> anywhere outside `dev-docs/` and the two migration FILENAMES that carry it is a
> straggler, not a survivor. **The schema is untouched**: the column is still
> `tenant_id`, the table still `tenants`, and `TenantContext` still says tenant,
> because the tenant is the billing subject and the workspace is its name.

A **seat** is a distinct user who is a member of at least one team. A tenant
admin in no team is free — which only holds because the tenant role grants
settings and billing and **no space access at all**.

Four words, four meanings: a tenant **admin**, a team **manager**, a space
**owner**, and a **member** at either of the first two. The team role governs the
roster; what a team may do in a space lives on the grant. **Never merge them.**

## One list of tasks, narrowed by filters

**A person has ONE list of tasks across every workspace, and narrows it
with filters** — never one list per workspace with a switch. My tasks walks
every personal space (`personalSpaceIds()`). What the session calls
`active_tenant_id` is the **default workspace**, chosen in Settings and
kept in `preferences` (`DefaultWorkspace`): it decides where a create with
no space lands and which workspace the settings tabs show, and nothing
else. The add-task box offers every workspace's My tasks, the default
first. Home, Focus, Plan my day and the spaces list narrow to one workspace
on `?org=` (`NarrowsToWorkspace`) through `Lens`, which
shrinks `visibleSpaceIds()` for the request — a filter after the access rules,
cleared in a `finally`, never a guard.
The workspace column and sort exist only for a reader in more than one.

> **THE CHOICE IS REMEMBERED, AND THE URL IS STILL THE TRUTH.** The rail's
> links are plain paths, so a filter that lived only in the query string was
> lost on the first navigation away from the page that set it.
> `RemembersWorkspaceLens` (alias `org.lens`, on those four routes and
> nowhere else) keeps it in the SESSION — never in `preferences`, which is the
> durable *default workspace* and a different question — and answers a page
> arriving without `org` with a **redirect** carrying it. That is what keeps a
> bookmark meaning one thing and covers every entry point rather than the rail
> alone — not the offline cache, which `sw.js` keys on the path alone
> (`pageKeyFor`), exactly as it always has for `?q=` and `?sort=`. **`?org=all` is a
> choice, not an absence**: without a token for it the memory could never be
> turned off, because a bare path is exactly what the middleware fills back in.
> The remembered id is re-checked against the membership list every request.
>
> **The one place the lens touches a write** is the create picker: "New space"
> under a lens opens on that workspace rather than the default one. A
> preselection the reader can see and change — the POST still validates
> `tenant_id` through `ChoosesWorkspace`.

## Reporting what somebody wrote

"Report" on a comment or a note (`App\Services\ContentReports`, one endpoint for
web, desktop and phones) emails the workspace's admins, less the reporter. It
goes to the superadmins as a bug report instead when the reporter asks for that,
when **another admin wrote it** (for a note, had a hand in it: its creator, its
last editor and its kept versions all count), or when no other admin can be reached: a report must
never land only with the person it is about. The author is not told.

- The client sends the row's id, never its text. The server reads the row through
  `visibleTo()`, so nobody can report what they cannot read, or invent it.
- **The letter carries the text**, which an admin outside a private space could
  not otherwise read. That is the reporter's choice, and the dialog says so.
- The answer's `to` says who received it. Show that, not what was asked for.

## Joining, and product-wide settings

**Joining a workspace is an invitation** (`App\Services\Invitations`):
an admin mints `/join/{token}` on their profile, the invitee takes it signed
in. Accepting runs as `piju_provisioning` — the invitee cannot read the row
through the application role. There is no master account: a person is one
`users` row with identities and memberships hanging off it; nothing merges
two accounts.

**Product-wide settings go in `system_settings`** (`App\Support\SystemSettings`),
not in `settings`, which is tenant-scoped: a "product" value stored there is
one per workspace and invisible to any console command. Today that is the
tasks mailbox and its poll state.
