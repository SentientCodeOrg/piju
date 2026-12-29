# Committing

**A finished piece of work is committed before you report it done.** Not left
in the working tree for somebody to find, and not batched up with the next
three things — the message is where the reasoning goes, and reasoning written
after four changes have piled up is written about none of them.

> ⚠️ **STAGE BY NAME. NEVER `git add -A`, `git add .` OR `git add -u`.**
> More than one session works in this tree at once — another agent, another
> terminal, you in a second window — and a broad add sweeps their half-finished
> work into your commit, under your message, where the next person looks for it
> in the wrong change entirely. `git status` showing thirty modified files is
> the normal state here, not a mess to tidy.
> ```bash
> git add resources/views/layouts/admin.blade.php resources/views/auth/layout.blade.php
> ```

> **A file you edited may already have somebody else's uncommitted changes in
> it**, and staging is per file, not per hunk. Stage your own hunks — build the
> blob from `git show HEAD:<path>` plus your edit and `git update-index
> --cacheinfo`, or `git apply --cached` a patch of just those hunks — or leave
> the file out of the commit and SAY SO. Committing the whole file is how the
> timezone commit would have taken another session's `phpunit.xml` with it.

> ⚠️ **A SWEEP ACROSS THE TREE — A RENAME, A CODEMOD, A FORMATTER — REBASES
> FIRST OR IT EATS COMMITS.** Rewriting a file means reading it, transforming
> it and writing it back; read it from a checkout that predates somebody's
> commit and the write does not merge with that commit, it REPLACES it. Nothing
> conflicts, nothing warns, and the reverted work is not in the diff you review
> — it is in the diff you did not look at.
>
> Measured on the organisation → workspace rename, 2026-09-03, which did it
> four times in one afternoon:
>
> - `resources/css/uikit-theme.css` was staged as a deletion and committed as
>   one. `layouts/admin.blade.php` still `@vite`d it, so every application page
>   answered 500 with `Unable to locate file in Vite manifest`. Repaired in
>   `dfda272` — after the deploy.
> - Every `appearance_theme_*` and `appearance_accent_*` string vanished from
>   `lang/it/app.php` while HEAD still had them. `__()` returns the key, so
>   the tab would have read `appearance_theme` on screen.
> - The whole dark-mode layer went back: the dark palette, the accents,
>   `--on-colour`, `Theme::palette()`, the page ground, and the two tests that
>   guard them — `MuteBeatsDarkTest` and `FindsFiles` deleted outright.
> - The theme picker's markup went with it while its CONTROLLER stayed, so
>   `AppearanceSettingsController` called `$request->theme()` on a request that
>   no longer had the method: **the Appearance tab's save answered 500 in
>   production**, and its own test suite was red when it shipped.
>
> So, before a sweep: `git fetch production main` and rebase onto it, run the
> sweep, then run the FULL suite — not the files you touched. Every one of the
> four was a green scoped run and a red suite. And after it, read
> `git diff --stat` for files you did not mean to touch and `git log --diff-filter=D`
> for files you deleted: a codemod that removes a file is telling you it did not
> understand it.

> ⚠️ **AND A HOOK NOW REFUSES THE COMMIT THAT WOULD DO IT.** Every rule above is
> one somebody has to remember while looking at a `git status` with thirty
> modified files in it, and the failure they are guarding against is the only
> one of the three that leaves no trace — a broad `git add` and a bare
> `git commit` are both plainly visible in `git show` afterwards, while a stale
> write is not in the diff you review at all.
>
> `.githooks/pre-commit` runs `App\Support\Git\StaleWrite` over what is
> staged and refuses two exact shapes: a blob that IS an older version of that
> path byte for byte, and one where every distinctive line some recent commit
> added — and HEAD still has — is missing. The second is the sweep case, which
> the first cannot see, because a swept file is old content plus the sweep's own
> transformation and so matches nothing in history. It names the commit being
> undone, not the one the content came from.
>
> ```bash
> php artisan piju:tree-doctor            # what in this tree is based on an older HEAD
> php artisan piju:tree-doctor --install  # point core.hooksPath at .githooks
> ```
>
> `composer setup` installs it and `composer install` keeps it pointed there, so
> a fresh clone and a fresh worktree both get it. Measured on this checkout the
> day it was written, **54 staged files would have reverted a commit** — three of
> them dropping `d61ff48`'s push strings out of `lang/{en,es,it}/app.php`.
>
> ⚠️ **IT FAILS OPEN, AND `--no-verify` IS THE HONEST ANSWER WHEN YOU MEAN IT.**
> No PHP, no guard file, a guard that throws — each lets the commit through with
> a warning, because the commit you cannot make is the one that fixes the guard.
> And deliberately deleting a feature trips it correctly: say so with
> `git commit --no-verify` rather than weakening the rule.
