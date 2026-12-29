# PiJu Desktop changelog

Add user-visible changes under `Unreleased` before preparing a release. The
version command moves those notes into a dated release entry; CI uses that
entry for GitHub release notes and the in-app update panel.

A security or serious bug fix: `npm run desktop:version -- patch --urgent`
ends its release heading with `(urgent)`, e.g. `## 0.1.37 - 2026-12-30 (urgent)`.
Every older copy then shows a notice it cannot dismiss until it updates, even
after later plain releases.

## Unreleased

## 0.1.36 - 2026-12-29

- Initial public open-source release (GNU AGPL-3.0).
