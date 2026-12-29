# Authenticated native runtime check

This explicit test entry runs the real mobile session functions, Expo SecureStore,
Expo SQLite, native randomness and shared command queue against a local Laravel
API. It is never imported by the production entry. The server creates and seeds
only `piju_test_mobile_device_smoke` on the disposable PostgreSQL cluster at port
5434. Starting it again resets that fixture database. Port 8117 must be free;
port 8118 must have no listener for the network-failure check.

## Run on an iOS simulator

From the repository root, with dependencies installed, Docker services running,
and an iOS simulator booted:

```sh
php apps/mobile/smoke/server.php
```

Leave that server running through both app launches. It uses the existing local
DevSeeder account, verifies its fixture email, and disables external mail,
broadcasts and queues. It refuses a Laravel configuration cache and verifies the
selected test database before seeding. Do not use an existing development server.

In another terminal, generate the ignored native project if it does not exist:

```sh
cd apps/mobile
npx expo prebuild --platform ios
cd ../..
```

Build with a separate bundle identifier and Xcode's generated simulator signing
entitlements. A copied unsigned app can render React Native while SecureStore
fails; manually signing that copy does not reproduce Xcode's simulator setup.

```sh
xcodebuild -workspace apps/mobile/ios/PiJu.xcworkspace \
  -scheme PiJu -configuration Release -sdk iphonesimulator \
  -destination 'platform=iOS Simulator,name=iPhone 17 Pro' \
  -derivedDataPath /tmp/piju-mobile-smoke \
  PRODUCT_BUNDLE_IDENTIFIER=app.piju.mobile.smoke \
  CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=- \
  ENTRY_FILE="$PWD/apps/mobile/smoke/index.tsx" build
xcrun simctl install booted /tmp/piju-mobile-smoke/Build/Products/Release-iphonesimulator/PiJu.app
xcrun simctl launch booted app.piju.mobile.smoke
```

Choose an installed simulator in `-destination` if its name differs. Wait for
`RESTART REQUIRED` on screen. A `FAIL` line means stop and inspect that stage.
Capture the first result, terminate the process, then launch the same installed
app without reinstalling or resetting the server:

```sh
xcrun simctl io booted screenshot /tmp/piju-smoke-phase1.png
xcrun simctl terminate booted app.piju.mobile.smoke
xcrun simctl launch booted app.piju.mobile.smoke
```

The second launch must show `COMPLETE`. Capture it with:

```sh
xcrun simctl io booted screenshot /tmp/piju-smoke-phase2.png
```

The fixture stores a checkpoint in `piju-device-smoke.db`, uses `smoke.`-prefixed
keychain keys and a separate bundle identifier. No token-bearing state or raw HTTP
body is printed. To repeat from scratch, stop and uninstall **only**
`app.piju.mobile.smoke`, then reinstall it and restart the fixture server. An
uninstall may retain keychain entries; the next successful sign-in overwrites the
fixture key and the successful sign-out removes it.

Afterward, stop the server with Ctrl-C and remove only this run's resources:

```sh
xcrun simctl terminate booted app.piju.mobile.smoke
xcrun simctl uninstall booted app.piju.mobile.smoke
docker compose exec -T db-test dropdb -U piju_root --if-exists piju_test_mobile_device_smoke
rm -rf storage/test-runs/piju_test_mobile_device_smoke
```

## Recorded result — 2026-09-20

Passed on iPhone 17 Pro / iOS 26.5 simulator, Expo SDK 57, Release/Hermes:

- Password sign-in and native keychain readback; authenticated workspace/task sync.
- Offline task creation, completion and scheduling in one durable local queue.
  A real failed native HTTP request leaves all three commands unchanged.
- Actual process termination and relaunch preserve the credential, SQLite task
  overlay and exact queue entries.
- Reconnection drains the commands to Laravel and reconciles one positive server
  task ID, completion and scheduled fields. Another sync introduces no duplicate.
- Sign-out clears local tasks and queue and removes the keychain credential; the
  same server token subsequently receives HTTP 401.

The first harness draft omitted the native randomness adapter for task creation;
production Composer already supplies it. Correcting the harness resolved that
failure. No production defect or production behavior change was needed.

Regression verification: 74 mobile tests, 581 core tests, both TypeScript checks,
PHP syntax check, and production iOS/Android Hermes exports passed.

This verifies native runtime integration, not taps through the production shell.
The offline case uses an unreachable loopback port, not airplane mode. Physical
iOS devices, Android runtime, UI navigation, OS background lifecycle, expired
sessions, second-factor/OAuth sign-in, notifications and attachment bytes remain
outside this check. Passing it is not complete mobile release acceptance.

## Shared component probe

`parity.tsx` is a separate, local-only entry for the consolidated task row,
comment layout, section caption and profile identity fields. Build it using the
same simulator command above, with `ENTRY_FILE="$PWD/apps/mobile/smoke/parity.tsx"`
and a distinct identifier such as `app.piju.mobile.parityprobe`. It uses fixture
text only and makes no API requests. Theme and Locale switch the fixture's state;
completion, opening and long press have separate visible counters. The profile
inputs exercise native text entry. This does not replace authenticated production
navigation, native gesture/scrolling checks or Android acceptance.
