# Google Play submission, Android

`listing.json` holds the public text; `icon-512.png`, `feature-*.png` and
`screens/` hold the graphics. Everything is entered by hand in Play Console. The
answers below are drafts: nothing has been declared to Google. Never write the
review account's password, or anything about the upload key, in this repository:
it is public.

## Order of work

1. Create the app in Play Console: name, `app.piju.mobile`, English (US) as the
   default language, App, Free. A free app can never become a paid download;
   subscriptions inside it stay possible. The page accepts three declarations.
2. Make the upload key (below) and build with `scripts/release-android.sh` from
   a clean `main`, after `0f3252403` or later is on it.
3. Fill in the forms below, upload to internal testing, try it on a real phone.
4. Closed test. A personal account opened after 13 November 2023 needs 12
   testers opted in for 14 days in a row before it can ask for production; the
   review of that request usually takes up to 7 days. Invite a few more than 12:
   one who leaves and comes back starts again from zero.
5. Ask for production access. Google asks how testers were found, what they
   used, what they said and what changed because of it: keep notes meanwhile.

## Missing before a build can be uploaded

- [ ] **Upload key.** `release-android.sh` reads `PIJU_UPLOAD_STORE_FILE`,
      `PIJU_UPLOAD_STORE_PASSWORD`, `PIJU_UPLOAD_KEY_ALIAS` and
      `PIJU_UPLOAD_KEY_PASSWORD` from `~/.gradle/gradle.properties`. The
      keystore stays outside the repository, with a backup in a second place.
      Google holds the app signing key; a lost upload key can be reset.
- [ ] **Push (optional for 1.0).** No Firebase project exists, so nothing is
      pushed to Android. Task reminders and the Focus timer are scheduled on the
      phone and work without it. Turning it on needs `google-services.json`,
      `android.googleServicesFile`, the server's `push.fcm` values and a change
      to the privacy policy, which now speaks of the iPhone only.
- [ ] **App Links.** After the first upload, copy every SHA-256 fingerprint of
      the app signing key that Play Console shows (a new app may have three) to
      `ANDROID_CERT_SHA256` on the production server, separated by commas.

**A change to `app.json` or to a config plugin moves the iPhone's runtime too**,
even one inside `android`: `runtimeVersion` is a fingerprint of the whole
project. An iPhone build already in the store then stops receiving updates until
a new one ships. Do such changes together: `googleServicesFile` for push, and
`blockedPermissions` for `SYSTEM_ALERT_WINDOW`, which Expo's template adds and
the release app never uses.

After every store build, publish the update again from the same commit
(`docs/handbook/workflow/phone-builds.md`). A phone that carries a debug-signed
PiJu must uninstall it before it can install the one from Play.

## User-generated content

Google counts as user-generated anything one user adds and another can see, with
no exemption for a private workspace. Comments, mentions and shared notes fit
that. What the
[policy](https://support.google.com/googleplay/android-developer/answer/9876937)
asks for, and where it is:

- **Terms accepted before posting:** the sign-in screen says that continuing
  accepts the terms, above their link. If Google wants an explicit act, make it a
  box to tick.
- **Reporting:** hold somebody else's comment, or open a note's menu, and choose
  Report. By default the workspace's admins receive it by email; the reporter can
  send it to our team instead, and so does the server when an admin wrote the text
  or there is no other admin. Those reach every superadmin by email and
  `/system/bugs`. Somebody has to read them and act: the policy holds the
  developer responsible, whoever runs the workspace.
- **Blocking a person:** not there, on purpose. The policy asks for it where one
  user can address another, as a mention does. Other work apps offer removal from
  the workspace instead, and hiding a colleague's comments can lose work. If a
  reviewer insists, add "hide this person".

## App content

| Form | Draft answer |
| --- | --- |
| Privacy policy | https://piju.app/privacy/ |
| Ads | No |
| App access | Restricted: sign-in required. See "Instructions for the reviewer" |
| Target audience | 16-17 and 18 and over. The privacy policy says PiJu is not for children under sixteen |
| Appeals to children | No |
| News, government, health, financial features | None |
| Advertising ID | Not used; the app does not hold the permission |
| Category | Productivity |
| Contact | hello@sentientcode.org, https://piju.app/ |
| Trader (EU DSA) | Not a trader: nothing is sold. Look at it again before any paid plan |
| Countries | To decide. All, or all but mainland China as on the App Store |

## Content rating

Category: utility, productivity, communication or other. Violence, sexuality,
language, drugs, gambling, purchases: No. Users can interact or exchange
content: Yes (comments, notes and files between members of a workspace). Shares
the user's location with others: No. Unrestricted web access: No.

## Data safety

Collects data: Yes. Shares data: No; the companies in the privacy policy work on
PiJu's behalf. Encrypted in transit: Yes. People can ask for deletion: Yes,
https://piju.app/support/. No answer here is "used for tracking" or advertising.

| Google's type | What it is here | Purpose | Required |
| --- | --- | --- | --- |
| Name, email address | the account | App functionality, account management | Yes |
| User IDs | the account's id | App functionality, account management | Yes |
| Photos, videos | files attached to a task or a note | App functionality | No |
| Files and docs | the same | App functionality | No |
| Calendar events | only a connected Google Calendar | App functionality | No |
| Other user-generated content | tasks, notes, comments, habits | App functionality | Yes |
| Device or other IDs | ML Kit's id for the installation; the push token, once push is on | App functionality, analytics | No |
| Diagnostics, other performance data | ML Kit's own usage figures | Analytics | No |

- The calendars on the phone are read on the phone and never sent: not collected.
- ML Kit comes with the camera screen that reads the pairing QR code. It
  [sends Google](https://developers.google.com/ml-kit/android-data-disclosure)
  device information, an installation id and performance figures. The privacy
  policy does not say so yet; it should before this form is sent.
- Server logs keep the IP address for security, as the privacy policy says. No
  location is derived from it.

## Account deletion

In the app: Profile, "Delete your account", which opens the web page that does
it. On the web: https://piju.app/support/ gives the steps and says what stays
(hours logged in a shared workspace, without the name).

## Permissions somebody may ask about

| Permission | Why |
| --- | --- |
| `READ_CALENDAR`, `WRITE_CALENDAR` | shows the phone's calendars beside the plan. The app only reads; expo-calendar asks for both |
| `SCHEDULE_EXACT_ALARM` | a reminder at the minute the person chose |
| `CAMERA` | photos attached to a task, and the pairing QR code |
| `POST_NOTIFICATIONS` | reminders and the Focus timer |

## Instructions for the reviewer

> Tap "Use email or username" and sign in with the account given here. There is
> no second factor. It holds a sample project, tasks due around today, a note
> and two habits.
>
> To report content, hold a comment written by somebody else, or open the menu
> of a shared note, and choose Report: it goes to the workspace's admins or, if
> you prefer, to our team. An admin can remove a person from the workspace.
>
> AI assist is off unless a workspace admin turns it on. Before the first
> request the app names Anthropic, says what is sent and asks for permission.
>
> The app loads signed JavaScript updates from our own server (expo-updates) for
> fixes. It never downloads native code.
>
> The app is free and sells nothing. Account deletion: Profile, then "Delete
> your account".

Make the account just before submitting with
`php artisan piju:review-account <email>` on the production server, because its
dates are relative to that day. Google needs it to keep working for as long as
the app is on Play. The shared demo account cannot sign in on a phone.
