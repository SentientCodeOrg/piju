# Desktop builds and releases

## Local builds and the separate Dev app

Use the shared Cargo target at `apps/desktop/src-tauri/target`. A local signed
build needs a **Developer ID Application** identity already imported into the
login Keychain. Put its exact name in `../.local-signing/apple-signing-identity`,
or set `APPLE_SIGNING_IDENTITY` in the environment. `../.local-signing/` sits beside
the checkout, shared with the other repos; certificate exports (`*.p12`, `*.pfx`)
and certificate requests are Git ignored. Never commit
an identity, certificate, password, private key or notarization credential.

```bash
cd apps/desktop
APPLE_SIGNING_IDENTITY="$(<../../../.local-signing/apple-signing-identity)" \
  CARGO_BUILD_JOBS=1 npm run tauri -- build --bundles app
codesign --verify --deep --strict src-tauri/target/release/bundle/macos/PiJu.app
```

Quit the running PiJu app through **PiJu → Quit PiJu** so its open notes and
sync work can finish. `bash apps/desktop/scripts/install-macos.sh` builds,
copies and verifies a candidate in `/Applications`, then keeps the previous
app as `/Applications/PiJu.previous.TIMESTAMP.app` before launching the new one.
Do not replace the existing app while it is running, or build into another
Cargo target or temporary checkout.

For a separate local test app, run
`bash apps/desktop/scripts/install-macos.sh --dev` from the repository root.
It installs `/Applications/PiJu Dev.app` with bundle ID
`com.piju.desktop.dev`, separate app data and Keychain credentials, and its own
`piju-dev://` browser return and Mac Services entry. It uses the **production**
PiJu API. Deploy the server's fixed `/login/app/dev` route before testing
browser sign-in; it returns to `piju-dev://auth` after the usual consent and
PKCE exchange. Dev cannot install release updates. The script can sign it with
the same Developer ID identity, but deliberately omits Apple notarization.
The two installed apps can coexist; quit the one being replaced before running
its install command.

A local Developer ID signature is sufficient for replacing the app on this Mac;
the local build is **not notarized**. For a direct download that opens normally
on other Macs, use the release workflow's notarized and stapled DMG.

## Local release

`npm run desktop:release-local -- desktop-vVERSION [--publish]` builds and
notarizes the release locally (keychain profile `piju`, `../.local-signing/`
keys, minisign) from a clean worktree of the tag. GitHub Actions remains
available for CI builds.

## Notarized release

The manual [Desktop signed release](../../../.github/workflows/desktop-release.yml)
workflow runs from an existing `desktop-vVERSION` tag: pass that tag as both
the dispatch ref (`--ref`) and the `tag` input, since the signing environments
allow only `desktop-v*` Git refs. The release builds macOS by default; the
Windows matrix entry can be restored when trusted signing is available. Its `desktop-signing`
environment needs a Developer ID Application `.p12` and identity
(`APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`),
Apple notarization credentials (`APPLE_ID`, app-specific `APPLE_PASSWORD`,
`APPLE_TEAM_ID`), `KEYCHAIN_PASSWORD` for CI, and the separate Tauri updater
signing key. Keep all of them out of Git.

On macOS, CI builds **both** `app,dmg` for the universal target. Tauri signs,
submits and staples `PiJu.app`; its DMG bundler signs the image but does not
notarize it. CI therefore submits that exact DMG with `xcrun notarytool submit`
and waits for Apple's answer before stapling it separately. CI checks the
built app and the app mounted from the DMG with `codesign`, Gatekeeper
(`spctl`) and `stapler`; the DMG with `spctl` and `stapler`; and the app
extracted from the updater archive with `codesign` and `stapler`. It also
checks that the executable contains arm64 and x86_64. A missing Apple ticket
stops the job before the beta release is published. The updater archive gets
its own Minisign verification before release metadata is generated.

`promote-stable` republishes the **same beta artifacts** after the beta
checklist and review in the protected `desktop-stable` environment; it does
not rebuild them. Add changes under `apps/desktop/CHANGELOG.md`'s `Unreleased`
heading and run `npm run desktop:version` before tagging; patch is the default,
with `-- minor` and `-- major` available explicitly, and `--urgent` for a
security or serious bug fix (older copies show a notice they cannot dismiss). CI puts that version's
notes into the GitHub release and updater feed, where the app displays them.
If a beta run fails before it creates a GitHub release, wait for the run to end,
fix the commit, delete the failed tag locally and on GitHub, then recreate that
same version tag at the corrected commit and rerun. Once a beta release exists,
keep its tag fixed and use a new version for changed binaries.
After promotion, the stable workflow runs
`bash apps/desktop/scripts/publish-server.sh desktop-vVERSION` over Tailscale
to copy the verified DMG and updater files to the PiJu update server. Static
nginx serves them from `/srv/docker/piju/releases`, outside Laravel. The DMG
lives at `/srv/docker/piju/releases/desktop/releases/desktop-vVERSION/macos-universal.dmg`,
and `https://releases.piju.app/desktop/latest/macos-universal.dmg` follows the
newest publish (the website links there). The feed is
`https://releases.piju.app/api/desktop/releases/latest` and names PiJu public
URLs. The app never needs a GitHub token. A local `--bundles app` build,
including PiJu Dev, is only for local testing. See
[Tauri's macOS signing guide](https://v2.tauri.app/distribute/sign/macos/) and
[Apple's notarization guide](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution).

## Updates inside the app

- **The About window owns the updater** (`about.html`, `src/about.tsx`; `about_open` builds it). It calls
  `release_check/download/install/restart` itself. Main is asked one thing: before installing, the window
  sends `about:hold {token}`; main answers `about:hold-reply {ok, token}` after taking
  `coordinator.installUpdate` (refused while the profile migrates or syncs), and keeps sync held until
  `about:installed {installed, token}` — or Rust's token-less one when the window is destroyed. An
  installed update keeps the hold until the restart. The hold lives at module scope in `App.tsx`, so a
  remount (language, sign-in) never loses it.
- **Main only peeks.** Its background check (a minute after launch, then every six hours) calls
  `release_peek`, which reads the feed and never touches the one shared `Pending` candidate the window
  downloads into — `release_check` would discard it. Main is granted `release_metadata` and
  `release_peek` only; `lib.rs`'s grant test enforces the split.
- **The menu label follows availability.** While main's quiet check holds a version, `menuLabels.ts` reads
  "Update to PiJu X…" for `piju-check-updates` (main re-publishes the labels when it changes); that item and
  the notice's "View update" call `about_open` with `update`, and the window confirms instead of just checking.
- **One step.** "Update and restart" runs `installWhenSafe()` and, if it installed, restarts at once; a failed
  restart (or a window reopened over an installed update) still offers "Restart PiJu". Before `release_restart`
  the window sends `about:restart {token}`; main runs what a quit runs (`platform/quit.ts`'s `flush`)
  and answers `about:restart-reply`; the window restarts on the reply or after `RESTART_TIMEOUT_MS`.
- **The window tells main what it found** (`about:checked {version|null}` → `DesktopUpdater.observe`), so the menu
  label and notice follow it; a quiet check also re-runs from `available`, so a pulled version does not stick.
  New window events go in Rust's `ABOUT_EVENTS`.
- **A new window's capability file must be listed in `tauri.conf.json`'s `app.security.capabilities`.**
  An unlisted file is silently ignored: the window loads, every `listen`/`invoke` is refused by the ACL,
  and it draws blank. `every_capability_file_is_enabled` guards it.
- After a rebuild, the first launch asks for the login keychain password (the signature changed); main
  stays blank until it is entered. That is not a crash.
