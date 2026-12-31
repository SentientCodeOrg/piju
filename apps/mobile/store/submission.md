# App Store submission, iPhone 1.0

`listing.json` holds the public text and `scripts/store-listing.mjs` saves it to
the draft in App Store Connect. This page holds what a person has to enter there.
Never write the review account's password in this repository: it is public.

## Before submitting

- [ ] Sign in with Apple works in production (guideline 4.8: the app offers Google).
- [ ] A push arrives on a TestFlight build, and tapping it opens the task.
- [ ] A new build is uploaded. 2611 still carries Expo's local-network keys.
- [ ] Nobody can be charged yet. Once a paid plan unlocks something the app
      shows, guideline 3.1.3(b) asks for the same purchase inside the app.

## Apple keys

One key from developer.apple.com serves both sign-in and push.

1. Identifiers, App ID `app.piju.mobile`: turn on Sign in with Apple.
2. Identifiers, new Services ID, for example `app.piju.signin`. Under Sign in
   with Apple choose the App ID above, domain `piju.app`, return URL
   `https://piju.app/login/apple/callback`.
3. Keys, new key with Apple Push Notifications service (sandbox and production)
   and Sign in with Apple. The `.p8` can be downloaded once.
4. Set on the production server, by the steps in
   `docs/handbook/workflow/deploying.md`: `APPLE_CLIENT_ID` (the Services ID),
   `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`, `APNS_TEAM_ID`,
   `APNS_KEY_ID`, `APNS_PRIVATE_KEY`. A private key goes on one line, in
   quotes, with `\n` for each line break.

## App Privacy

Nothing is used for tracking. Everything below is linked to the person and
collected for App Functionality only.

| Apple's type | What it is here |
| --- | --- |
| Name, Email Address | the account |
| User ID | the account's id |
| Device ID | the push token |
| Photos or Videos | files attached to a task or a note |
| Other User Content | tasks, notes, comments, other files, Google Calendar events |

The iPhone's own calendars stay on the phone, so they are not collected.

## Age rating

Every content question: None. Messaging and Chat: Yes (comments between members
of a workspace). User-Generated Content, Social Media, Unrestricted Web Access,
Gambling, Contests, Advertising: No.

## Notes for App Review

> Sign in with "Use email or username" and the account given above. It holds a
> sample project, tasks due around today, a note and two habits.
>
> The app includes Home Screen and Lock Screen widgets, a Live Activity for the
> Focus timer, a share extension, an "Add a task" Siri intent and Time-Sensitive
> notifications for task reminders.
>
> AI assist is off unless a workspace admin turns it on. Before the first request
> the app names Anthropic, says what is sent and asks for permission.
>
> The app loads signed JavaScript updates from our own server (expo-updates) for
> fixes. They do not change the purpose of the app or add features that were not
> reviewed.
>
> The app is free and sells nothing. Account deletion: Profile, then
> "Delete your account".
>
> People can report a comment or a note that someone else wrote: touch and hold
> the comment, or open the note's menu, then choose "Report". The report goes to
> the workspace's admins or to our team. The demo account works alone, so it
> shows no content from other people.

Create the account just before submitting, because its dates are relative to
that day: `php artisan piju:review-account <email>` on the production server. A
reviewer may delete it, so run it again before each new submission.
