/**
 * The account this phone is signed in as: a face, a name, a handle, a language
 * and a zone.
 *
 * ⚠️ A PAGE, NOT A SHEET, AND THE DIFFERENCE IS WHAT IS ON IT. The sheet this
 * replaces answered one question — whose tasks are these — with an address and
 * a name field, and a modal is right for one question. A profile is a place: a
 * picture somebody wants to change, the handle colleagues type to mention them,
 * the language their mail arrives in. Under More, one tap down, beside Sync.
 *
 * ⚠️ THE PICTURE IS FETCHED WITH THE BEARER TOKEN, WHICH IS WHY IT NEEDED A
 * ROUTE OF ITS OWN. The web serves a face from inside its session guard, so
 * until `/api/v1/profile/photo` existed this app could draw initials and
 * nothing else — an `<Image>` pointed at the web's address gets the sign-in
 * page. React Native's `Image` takes headers on the source, which is the whole
 * mechanism.
 *
 * ⚠️ AND THE `v=` MOVES WHEN THE PICTURE DOES. The response is cacheable for a
 * week on purpose — a face is the same bytes every time — so a new upload has
 * to change the address or the phone draws the old one until next Tuesday.
 *
 * ⚠️ EVERY FIELD HERE IS ONE A PHONE IS ENTITLED TO CHANGE, and the list is a
 * security boundary rather than a roadmap. The password, the address, the
 * second factor and account deletion each want a session and a second factor —
 * which is exactly what a long-lived credential in a keychain is not. They link
 * out to the browser and say so, rather than offering a control that refuses.
 *
 * ⚠️ THE TEXT FIELDS ARE UNCONTROLLED. A controlled `TextInput` re-seeded from
 * a fetch drops keystrokes on this app — proven once on the sign-in screen —
 * so each holds its own value and the ref is read on save.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View,
} from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { useHeaderHeight } from '@react-navigation/elements';
import { useNavigation } from '@react-navigation/native';

import { AppBar, Chip } from '../parts';
import { Glyph, ICON } from '../icons';
import { TitleMenu } from '../MoreMenu';
import { ContextMenu, pointOf, CORNER, type Anchor } from '../sheets/ContextMenu';
import { RAIL_CLEARANCE } from '../surface';
import { colour, radius, space, text, themed } from '../theme';
import { ProfileIdentityFields } from '@piju/ui/components/settings/ProfileIdentityFields';
import { Toggle } from '@piju/ui/components/settings/Toggle';
import { profileStrings } from '@piju/ui/generated/profile';
import { profileLabels } from '@piju/ui/profile-labels';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { SharedTokens } from '../SharedTokens';
import { strings, languageName, SHIPPED_LANGUAGES } from '../strings';
import { useApp, useView } from '../state';
import {
  ProfileError, TIME_FORMATS, WEEK_STARTS, profile, saveProfile, uploadPhoto,
  type ProfileEdits, type TimeFormat, type WeekStart,
} from '@piju/core/wire/profile';
import { queuedProfilePreferences } from '@piju/core/store/queue';
import { rememberSuggestions } from '@piju/core/view/suggest';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { pickMedia } from '../attach';
import { type CredentialSheetProps } from '../sheets/CredentialSheet';
import { useSheet } from '../sheets/host';
import { AUTH_BASE_URL, cacheOwnPhoto, deviceRandomBytes, deviceTimezone, deviceUploader } from '../platform';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { withdrawAiConsent } from '@piju/core/wire/aiConsent';

/**
 * The language, as one row: its own name and a chevron, opening a menu of every
 * language with the current one ticked. iOS's is the system menu (`TitleMenu`,
 * as a space's dropdowns); Android's is the JS `ContextMenu` under the finger.
 */
function LanguageRow({ label, value, tags, onPick }: {
  label: string; value: string; tags: string[]; onPick: (tag: string) => void;
}): React.ReactElement {
  const [at, setAt] = useState<Anchor | null>(null);
  // Laid out like the zone below it (caption, then value): the iOS menu host is only as wide as what it wraps.
  const closed = (
    <View style={[styles.pick, styles.value]}>
      <Text style={text.body}>{languageName(value)}</Text>
      <Glyph name="expand" size={ICON.inline} color={colour.faint} />
    </View>
  );
  const groups = [{ key: 'languages', items: tags.map((tag) => ({ key: tag, label: languageName(tag), on: tag === value, onPress: () => onPick(tag) })) }];

  const caption = <Text style={[text.label, styles.field]}>{label}</Text>;

  if (Platform.OS === 'ios') {
    return <>{caption}<View style={styles.menuStart}><TitleMenu accessibilityLabel={label} groups={groups}>{closed}</TitleMenu></View></>;
  }

  return (
    <>
      {caption}
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={(event) => setAt(pointOf(event) ?? CORNER)}>{closed}</Pressable>
      {at ? <ContextMenu at={at} closeLabel={strings.cancel} groups={groups} onClose={() => setAt(null)} /> : null}
    </>
  );
}

/** Where the web keeps everything this page will not touch. */
const MANAGE_PATH = '/account/profile';

/** Where the web asks for the second factor before a password or an address is changed. */
const SECURITY_PATH = '/account/security#profile-password';

/**
 * Where deleting the account is finished.
 *
 * ⚠️ A ROW OF ITS OWN, AND THE STORE IS WHY. App Store 5.1.1(v): an app that
 * lets somebody make an account has to let them START deleting it from inside
 * the app, and a clearly-labelled link to the page that completes it is
 * accepted. It was a clause in the Manage blurb until this, which is not a
 * control anybody finds. The act itself stays on the web — it types an address
 * back and it wants a session, which a keychain token is not.
 *
 * ⚠️ NO `#profile-delete` ON THE END. The block has an anchor, and Tier A
 * renders no `id`s, so a fragment scrolls to nothing (`ProfileView`'s own
 * docblock). The page draws the delete block without it.
 */
const DELETE_PATH = '/account/profile';

export function ProfileScreen({ onBack }: { onBack: () => void }): React.ReactElement {
  const app = useApp();
  // ⚠️ THE HEADER'S OWN HEIGHT (D9, adversarial review): a pushed screen's
  // native header eats into `KeyboardAvoidingView`'s own measurement of "the
  // top of this view", so padding without it under-pads by a whole header —
  // the keyboard sits a header's height too low on top of the last field.
  const headerHeight = useHeaderHeight();
  const navigation = useNavigation();
  const labels = profileLabels(app.locale);
  const [saving, setSaving] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  /**
   * What the server refused, field by field.
   *
   * ⚠️ DRAWN UNDER THE BOX IT IS ABOUT, NOT ONLY AT THE FOOT. A handle that is
   * already taken used to produce one grey line at the bottom of a long form
   * saying the server would not take that — which names neither the reason nor
   * the field, so the commonest refusal this screen has read as nothing
   * happening at all.
   */
  const [refused, setRefused] = useState<Record<string, string>>({});
  const [zone, setZone] = useState<string | null | undefined>(undefined);
  /** Whether the stored zone may keep following this handset. `undefined` is untouched. */
  const [auto, setAuto] = useState<boolean | undefined>(undefined);
  const [language, setLanguage] = useState<string | null | undefined>(undefined);
  const [photoAt, setPhotoAt] = useState(0);
  /**
   * Week start / time format: each tap queues its own `profile.preferences`
   * row through `app.savePreferences` — never batched into the Save button
   * below, which is for the fields this screen holds until pressed. The chips
   * read `app.weekStart`/`app.timeFormat`, which that call moves at once, so a
   * pick draws offline and survives a server answer still in flight.
   *
   * ⚠️ BOTH ROWS ARE DISABLED WHILE EITHER IS MID-SAVE. `savePreferences` works
   * out the new region from the one held now, so a second tap racing the first
   * would be built on the OLD other field and put it back.
   */
  const [regionSaving, setRegionSaving] = useState<'week_start' | 'time_format' | null>(null);
  const [regionTrouble, setRegionTrouble] = useState<string | null>(null);
  const saveRegion = async (edits: { weekStart: WeekStart } | { timeFormat: TimeFormat }) => {
    if (('weekStart' in edits ? edits.weekStart === app.weekStart : edits.timeFormat === app.timeFormat)) {
      return;
    }

    setRegionSaving('weekStart' in edits ? 'week_start' : 'time_format');
    setRegionTrouble(null);

    try {
      await app.savePreferences(edits);
    } catch {
      setRegionTrouble(strings.profileFailed);
    } finally {
      setRegionSaving(null);
    }
  };
  /** The suggestions switch queues its own `profile.preferences` row the moment it is flipped, like the two chips above. */
  const saveSuggestions = async (next: boolean) => {
    setRegionTrouble(null);
    setSaved((was) => ({ ...was, quick_add_suggestions: next }));

    try {
      await app.savePreferences({ quickAddSuggestions: next });
      await rememberSuggestions(app.db, next);
    } catch {
      setSaved(({ quick_add_suggestions: _undone, ...rest }) => rest);
      setRegionTrouble(strings.profileFailed);
    }
  };
  /** Takes the Anthropic consent back (GDPR Art. 7(3)): its own request, like the two switches above. */
  const withdrawConsent = async () => {
    setRegionTrouble(null);

    try {
      if (!app.transport || !(await withdrawAiConsent(app.transport))) throw new Error('refused');
      setSaved((was) => ({ ...was, ai_consent: false }));
    } catch {
      setRegionTrouble(strings.profileFailed);
    }
  };
  const openCredential = useSheet<CredentialSheetProps>('credentialSheet');
  // The profile is re-read rather than patched in place: `has_password` and
  // the address are both the server's answer.
  const credentialDone = () => setPhotoAt(Date.now());
  const name = useRef('');
  const handle = useRef<string | null>(null);

  // ⚠️ `held` IS ALSO NULL WHILE THE READ IS IN FLIGHT: only a read that failed says it failed.
  const [unread, setUnread] = useState(false);
  const held = useView(async (one) => {
    if (!one.transport) {
      setUnread(true);
      return null;
    }

    try {
      const answer = await profile(one.transport);
      setUnread(false);

      // Quick add suggests offline too, so this device keeps the switch it just learned (unless a pick of it is still queued).
      void queuedProfilePreferences(one.db)
        .then((q) => { if (!q || !('quick_add_suggestions' in q)) return rememberSuggestions(one.db, answer.quickAddSuggestions); })
        .catch(() => undefined);
      return answer;
    } catch {
      // ⚠️ NULL RATHER THAN A THROW. This page opens over a working app; an
      // account that cannot be read right now is a line that says so, not a
      // blank screen and not a crash.
      setUnread(true);
      return null;
    }
  }, [photoAt]);

  // What is queued and not yet sent lies over the server's answer, which an offline phone may not have at all.
  const queued = useView((one) => queuedProfilePreferences(one.db), []);
  /**
   * What this screen has just saved, kept over `held` until a newer read arrives: the queue empties
   * the moment a sync sends it, and the profile GET that would show the new value is still in flight.
   */
  const [saved, setSaved] = useState<Record<string, unknown>>({});
  // A read that lands while the queue still holds a save is as old as that save, so it clears nothing.
  useEffect(() => { if (queued === null) setSaved({}); }, [held]); // eslint-disable-line react-hooks/exhaustive-deps
  const layer = { ...saved, ...queued };
  const stored = (key: string, fallback: unknown) => (key in layer ? layer[key] : fallback);

  // The stored answer until somebody picks one, then theirs. `undefined` is
  // "untouched", which is different from an explicit null.
  const wantedZone = zone === undefined ? (stored('timezone', held?.timezone ?? null) as string | null) : zone;
  const wantedLanguage = language === undefined ? (stored('language', held?.language ?? null) as string | null) : language;
  const mine = deviceTimezone();

  /**
   * ⚠️ THERE IS NO "FOLLOW THE PRODUCT" ON THIS SCREEN ANY MORE, and the
   * reason is what a phone is. The web offers a blank option because a browser
   * is a window onto a workspace and the workspace's own language and hours
   * are a sensible thing to inherit; a handset is a thing somebody carries,
   * whose language and clock they have already set once, deliberately, in
   * Settings. Offering them "follow the product" there asked which product,
   * and the honest answer — the workspace's `locale`, or `piju.timezone`,
   * whichever falls out of a chain five deep — is not a choice anybody can
   * make on a phone. So the phone's own answer is the default, the reader may
   * override it, and `state.tsx` is what makes the default true rather than a
   * caption. The web keeps its blank option and its own words for it.
   */
  const shownZone = wantedZone ?? mine;
  /**
   * ⚠️ NOT THE SAME QUESTION AS "IS THE ZONE THE PHONE'S". Somebody who pinned
   * Rome from the web while standing in Rome holds the handset's own string
   * and will NOT move when they fly, so telling them this follows the phone
   * would be false on the one day it mattered. Following means either nothing
   * is stored — `state.tsx` fills that from the handset on the next look — or
   * `timezone_auto` says a reader asked for exactly this.
   */
  const followsPhone = shownZone !== null && shownZone === mine
    && (wantedZone === null || (stored('timezone_auto', held?.timezoneAuto ?? false) as boolean));

  /**
   * The reader's face, fetched with the credential rather than pointed at.
   *
   * ⚠️ `Image` DOES NOT CARRY THE TOKEN ON ANDROID. This used to hand the
   * source a `headers` object, which iOS honours and Android's loader drops —
   * the access log showed 200 from CFNetwork and 401 from okhttp for the same
   * account in the same minute, so the picture simply never appeared on one of
   * the two platforms. `cacheOwnPhoto` does the request the app's own way and
   * hands back a file, which every loader can read.
   */
  const [face, setFace] = useState<string | null>(null);

  useEffect(() => {
    const token = app.pairing?.token;
    const base = app.pairing?.baseUrl;

    if (held?.hasPhoto !== true || token === undefined || base === undefined) {
      setFace(null);

      return;
    }

    let alive = true;

    void cacheOwnPhoto(`${base}/api/v1/profile/photo?v=${photoAt}`, token).then((uri) => {
      if (alive) {
        setFace(uri);
      }
    });

    return () => { alive = false; };
  }, [held?.hasPhoto, app.pairing?.token, app.pairing?.baseUrl, photoAt]);

  const save = async () => {
    setSaving(true);
    setTrouble(null);
    setRefused({});

    try {
      const edits: ProfileEdits = {};
      const typed = name.current.trim();

      if (typed !== '' && typed !== held?.name) {
        edits.name = typed;
      }

      // ⚠️ AN EMPTY HANDLE IS NULL, NOT `''`. The column is unique, so a second
      // account cleared to the empty string would collide with the first —
      // and "no handle" is a real answer: it means nobody can mention them.
      if (handle.current !== null && handle.current.trim() !== (held?.username ?? '')) {
        edits.username = handle.current.trim() === '' ? null : handle.current.trim();
      }

      // Language and zone are queued, so they save with no signal; only the identity fields below need the server.
      // Only what differs from what is stored: a pick of the value already ticked queues nothing.
      const changed = {
        ...(zone !== undefined && zone !== stored('timezone', held?.timezone) && { timezone: zone }),
        ...(auto !== undefined && auto !== stored('timezone_auto', held?.timezoneAuto) && { timezoneAuto: auto }),
        ...(language !== undefined && language !== stored('language', held?.language) && { language }),
      };

      if (Object.keys(changed).length > 0) {
        await app.savePreferences(changed);
        setSaved((was) => ({
          ...was,
          ...('timezone' in changed && { timezone: changed.timezone }),
          ...('timezoneAuto' in changed && { timezone_auto: changed.timezoneAuto }),
          ...('language' in changed && { language: changed.language }),
        }));
      }

      if (zone !== undefined || auto !== undefined || language !== undefined) {
        setZone(undefined);
        setAuto(undefined);
        setLanguage(undefined);
      }

      if (Object.keys(edits).length > 0 && app.transport) {
        await saveProfile(app.transport, edits);
        app.touch();
      }

      onBack();
    } catch (error) {
      // ⚠️ A NAME CANNOT BE QUEUED: with no answer from the server it is said so, not "failed".
      setTrouble(error instanceof ProfileError ? error.message : error instanceof Error && error.name === 'TransportError' ? mobileLabels(app.locale).needsConnection : strings.profileFailed);
      setRefused(error instanceof ProfileError ? { ...error.fields } : {});
    } finally {
      setSaving(false);
    }
  };

  /**
   * ⚠️ THE PICKER, THEN ONE REQUEST, AND NO QUEUE. A photograph is not work
   * this app owns for days the way a task is — if there is no signal the honest
   * answer is "not now", which is what the upload's own error says.
   */
  const replacePhoto = async () => {
    if (!app.pairing) {
      return;
    }

    const picked = await pickMedia();

    if (!picked) {
      return;
    }

    setTrouble(null);
    setRefused({});

    try {
      await uploadPhoto(deviceUploader, {
        baseUrl: app.pairing.baseUrl,
        token: app.pairing.token,
        file: picked,
        idempotencyKey: mintIdempotencyKey(deviceRandomBytes),
      });

      // Moves the `v=` and re-reads the profile, so `has_photo` and the bytes
      // are both the server's answer rather than an assumption.
      setPhotoAt(Date.now());
    } catch (error) {
      setTrouble(error instanceof ProfileError ? error.message : strings.profileFailed);
      setRefused(error instanceof ProfileError ? { ...error.fields } : {});
    }
  };

  // Save is in the header, where a thumb reaches it; `saveNow` keeps the item pointed at this render's draft.
  const saveNow = useRef(save);
  saveNow.current = save;
  const blocked = saving;
  useEffect(() => {
    const label = saving ? strings.saving : strings.save;

    navigation.setOptions({
      headerRight: () => (
        <Pressable testID="profile-save" accessibilityRole="button" accessibilityState={{ disabled: blocked }}
          disabled={blocked} onPress={() => void saveNow.current()} hitSlop={12}>
          <Text style={[text.body, styles.saveText, blocked && styles.off]}>{label}</Text>
        </Pressable>
      ),
      // iOS draws bar items from these, so the text button above shows only when they are cleared.
      unstable_headerRightItems: Platform.OS !== 'ios' ? undefined : () => [{ type: 'button' as const, label, variant: 'done' as const, tintColor: colour.accent, disabled: blocked, onPress: () => void saveNow.current() }],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation, saving, blocked, app.locale]);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? headerHeight : 0}
      style={styles.screen}
      // ⚠️ SEE HomeScreen: without it Fabric hoists the ScrollView out and the header loses it.
      collapsable={false}
    >
      <ScrollView keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        {/* ⚠️ THE TITLE IS THE NATIVE HEADER'S NOW (D9); only the email stays. */}
        <AppBar note={held?.email ?? null} />

        <View style={styles.face}>
          <Pressable onPress={() => void replacePhoto()} style={styles.faceTap}>
            {face
              ? <Image source={{ uri: face }} style={styles.photo} />
              : (
                <View style={[styles.photo, styles.initials]}>
                  <Text style={[text.title, { color: colour.accentDeep }]}>{held?.initials ?? '··'}</Text>
                </View>
              )}
            <Text style={[text.small, styles.faceHint]}>{strings.profilePhotoChange}</Text>
          </Pressable>
        </View>

        {/* Name and handle need the server (no queued command writes them), so an offline phone with no profile read yet draws only the preferences below. */}
        {held ? (
          <SharedTokens>
            <View style={styles.identity}>
              <ProfileIdentityFields name={held.name} username={held.username ?? ''} labels={labels.identity}
                size="lg" errors={{ name: refused.name, username: refused.username }}
                onName={(value) => { name.current = value; }} onUsername={(value) => { handle.current = value; }} />
            </View>
          </SharedTokens>
        ) : null}
        <>

            {/* ⚠️ NULL IS ENGLISH ON THIS PHONE (`profileLocale`), which is what `app.locale`
                draws, so the row names and ticks that — never a chip nobody chose. */}
            <LanguageRow label={labels.language} value={wantedLanguage ?? app.locale} tags={held?.languages ?? app.languages ?? SHIPPED_LANGUAGES} onPick={setLanguage} />
            <Text style={[text.small, styles.hint]}>{labels.languageHint}</Text>

            {/* ⚠️ OFFERED AS THIS PHONE'S, NOT AS FOUR HUNDRED IANA ROWS.
                `users.timezone` decides which tasks are late, what "today"
                means and when a reminder fires — and the case worth serving is
                somebody who has moved, whose phone already worked it out. */}
            <Text style={[text.label, styles.field]}>{labels.timezone}</Text>
            <Text style={[text.body, styles.value]}>{shownZone ?? strings.timezoneUnknown}</Text>

            {followsPhone ? (
              <Text style={[text.small, styles.hint]}>{strings.timezoneFollowsPhone}</Text>
            ) : null}

            <View style={styles.choices}>
              {/* ⚠️ THE ONLY CHIP LEFT, AND IT APPEARS ONLY WHEN IT WOULD DO
                  SOMETHING. A zone that already matches the handset needs no
                  offer to adopt the handset, and the line above has already
                  said so — whereas a zone pinned from the web (which is the
                  only place a specific one can be chosen) is exactly the case
                  somebody who has moved needs a way out of. It is also what
                  turns following back ON for a zone pinned to this very city:
                  the string matches and the behaviour does not. */}
              {mine && !followsPhone ? (
                <Chip
                  icon="when"
                  label={`${labels.useThisPhone} · ${mine}`}
                  onPress={() => { setZone(mine); setAuto(true); }}
                />
              ) : null}
            </View>

            {/* Week start / time format — plan
                `dev-docs/2026-09-25-week-start-and-time-format.md` §6: each row
                PATCHes its own field the moment it is tapped. */}
            <Text style={[text.label, styles.field]}>{labels.region.weekStart}</Text>
            <View style={styles.choices}>
              {WEEK_STARTS.map((value: WeekStart) => (
                <Chip
                  key={value}
                  label={value === 'monday' ? labels.region.weekStartMonday
                    : value === 'sunday' ? labels.region.weekStartSunday : labels.region.weekStartSaturday}
                  tone={app.weekStart === value ? 'accent' : 'plain'}
                  onPress={regionSaving === null ? () => void saveRegion({ weekStart: value }) : undefined}
                />
              ))}
            </View>
            <Text style={[text.small, styles.hint]}>{labels.region.weekStartHint}</Text>

            <Text style={[text.label, styles.field]}>{labels.region.timeFormat}</Text>
            <View style={styles.choices}>
              {TIME_FORMATS.map((value: TimeFormat) => (
                <Chip
                  key={value}
                  label={value === 'auto' ? labels.region.timeFormatAuto
                    : value === '24h' ? labels.region.timeFormat24h : labels.region.timeFormat12h}
                  tone={app.timeFormat === value ? 'accent' : 'plain'}
                  onPress={regionSaving === null ? () => void saveRegion({ timeFormat: value }) : undefined}
                />
              ))}
            </View>
            <Text style={[text.small, styles.hint]}>{labels.region.timeFormatHint}</Text>
            <SharedTokens>
              <Toggle
                label={profileStrings[app.locale]?.quick_add_suggestions ?? profileStrings.en.quick_add_suggestions}
                hint={profileStrings[app.locale]?.quick_add_suggestions_hint ?? profileStrings.en.quick_add_suggestions_hint}
                value={stored('quick_add_suggestions', held?.quickAddSuggestions ?? true) as boolean}
                onChange={(next) => void saveSuggestions(next)}
                testID="phone-profile-quick-add-suggestions"
              />
            </SharedTokens>
            {regionTrouble ? <Text style={[text.small, styles.trouble]}>{regionTrouble}</Text> : null}
            {regionSaving ? <Text style={[text.small, styles.hint]}>{strings.saving}</Text> : null}
        </>

        {held ? (
          <>

            {/* The reader's own yes to sending text to Anthropic; the button is there only while it holds. */}
            <Text style={[text.label, styles.field]}>{labels.aiConsent.title}</Text>
            {stored('ai_consent', held.aiConsent === true) ? (
              <>
                <Text style={[text.small, styles.hint]}>{labels.aiConsent.on}</Text>
                <View style={styles.choices}>
                  <Chip testID="phone-profile-ai-consent-withdraw" label={labels.aiConsent.withdraw} onPress={() => void withdrawConsent()} />
                </View>
              </>
            ) : <Text style={[text.small, styles.hint]}>{labels.aiConsent.off}</Text>}

            {/* ⚠️ THESE TWO ARE THE ONLY ACTS ON THIS PAGE THAT COST THE
                CURRENT PASSWORD, so they sit under a heading of their own
                rather than among the name and the zone. What is being changed
                is how somebody signs in, not what they are called. */}
            <Text style={[text.label, styles.field]}>{strings.security}</Text>

            {/* ⚠️ AN ACCOUNT WITH NO PASSWORD IS SENT TO THE WEB FOR BOTH. There
                is nothing this phone could ask for that the server could check,
                so the API refuses such an account outright — see
                `CredentialRequest` — and a row that opened a sheet only to be
                refused would be worse than one that says where to go. The web
                can ask for the second factor; a device token cannot. The first
                version of this page offered "Set a password" here, which let
                the token alone mint one — the review that found it is why the
                rows read the way they do. */}
            <Pressable
              onPress={() => {
                if (held.hasPassword) {
                  openCredential({
                    what: 'password',
                    email: held.email,
                    onClose: () => {},
                    onDone: credentialDone,
                  });
                } else {
                  void WebBrowser.openBrowserAsync(app.serverUrl + SECURITY_PATH);
                }
              }}
              style={({ pressed }) => [styles.row, pressed ? { backgroundColor: colour.surface2 } : null]}
            >
              <View style={styles.rowText}>
                <Text style={text.card}>{strings.passwordRow}</Text>
                <Text style={text.small}>
                  {held.hasPassword ? strings.passwordRules : strings.passwordNone}
                </Text>
              </View>
              <Glyph name="forward" size={ICON.inline} color={colour.faint} />
            </Pressable>

            <Pressable
              onPress={() => {
                if (held.hasPassword) {
                  openCredential({
                    what: 'email',
                    email: held.email,
                    onClose: () => {},
                    onDone: credentialDone,
                  });
                } else {
                  void WebBrowser.openBrowserAsync(app.serverUrl + SECURITY_PATH);
                }
              }}
              style={({ pressed }) => [styles.row, pressed ? { backgroundColor: colour.surface2 } : null]}
            >
              <View style={styles.rowText}>
                <Text style={text.card}>{strings.emailRow}</Text>
                <Text style={text.small}>
                  {held.hasPassword ? held.email : `${held.email} — ${strings.emailNeedsPassword}`}
                </Text>
              </View>
              <Glyph name="forward" size={ICON.inline} color={colour.faint} />
            </Pressable>

            {trouble ? <Text style={[text.small, styles.trouble]}>{trouble}</Text> : null}

            {/* ⚠️ THE BROWSER, AND NOT A WEB VIEW INSIDE THE APP. This app holds
                a bearer token precisely so it does not hold a session cookie on
                `.piju.app` — §8 of the plan — and a web view would be exactly
                that cookie, in a jar this app owns. */}
            <Pressable
              onPress={() => void WebBrowser.openBrowserAsync(app.serverUrl + MANAGE_PATH)}
              style={({ pressed }) => [styles.link, pressed ? { backgroundColor: colour.surface2 } : null]}
            >
              <View style={styles.rowText}>
                <Text style={text.card}>{strings.profileManage}</Text>
                <Text style={text.small}>{strings.profileManageBlurb}</Text>
              </View>
              <Glyph name="forward" size={ICON.inline} color={colour.faint} />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => void WebBrowser.openBrowserAsync(app.serverUrl + DELETE_PATH)}
              style={({ pressed }) => [styles.link, pressed ? { backgroundColor: colour.surface2 } : null]}
            >
              <View style={styles.rowText}>
                <Text style={[text.card, styles.danger]}>{strings.deleteAccountRow}</Text>
                <Text style={text.small}>{strings.deleteAccountBlurb}</Text>
              </View>
              <Glyph name="forward" size={ICON.inline} color={colour.faint} />
            </Pressable>
          </>
        ) : (
          <Text style={[text.small, styles.field]}>{unread ? strings.profileUnknown : surfaceLabels(app.locale).loading}</Text>
        )}

        {/* App Store 5.1.1(i): public pages on the marketing host, so signed in or not. */}
        {([['/privacy/', strings.privacyPolicy], ['/terms/', strings.termsOfService]] as const).map(([path, label]) => (
          <Pressable
            key={path}
            accessibilityRole="link"
            accessibilityLabel={label}
            onPress={() => void WebBrowser.openBrowserAsync(AUTH_BASE_URL + path)}
            style={({ pressed }) => [styles.link, pressed ? { backgroundColor: colour.surface2 } : null]}
          >
            <View style={styles.rowText}>
              <Text style={text.card}>{label}</Text>
            </View>
            <Glyph name="forward" size={ICON.inline} color={colour.faint} />
          </Pressable>
        ))}

        <View style={styles.tail} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const PHOTO = 96;

const styles = themed(() => ({
  identity: { gap: space.lg, marginTop: space.lg, paddingHorizontal: space.lg },
  screen: { flex: 1, backgroundColor: colour.paper },
  face: { alignItems: 'center', paddingTop: space.md, paddingBottom: space.lg },
  faceTap: { alignItems: 'center', gap: space.sm },
  photo: { width: PHOTO, height: PHOTO, borderRadius: radius.pill, backgroundColor: colour.accentTint },
  initials: { alignItems: 'center', justifyContent: 'center' },
  faceHint: { color: colour.accentDeep },
  field: { paddingHorizontal: space.lg, paddingTop: space.lg },
  value: { paddingHorizontal: space.lg, paddingTop: space.xs },
  hint: { paddingHorizontal: space.lg, paddingTop: space.xs },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.sm },
  trouble: { paddingHorizontal: space.lg, paddingTop: space.md, color: colour.brickInk },
  danger: { color: colour.brickInk },
  pick: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  menuStart: { alignSelf: 'flex-start' },
  saveText: { color: colour.accentDeep, fontWeight: '600' },
  off: { color: colour.faint },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    marginTop: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md + 2,
    backgroundColor: colour.surface,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colour.line,
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md + 2,
    backgroundColor: colour.surface,
    borderTopWidth: 1,
    borderTopColor: colour.line,
  },
  rowText: { flex: 1, gap: 2 },
  tail: { height: RAIL_CLEARANCE },
}));
