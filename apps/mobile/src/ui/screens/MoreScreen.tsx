/**
 * Settings (Q5): what the More tab opened until More became the bar's popover
 * (M, D17). Its title is `CATALOGUE.settings`; it is a slot or a popover tile
 * like any other destination.
 *
 * ⚠️ SYNC LIVES HERE NOW, AND THAT IS A CLAIM ABOUT THE PRODUCT. A tab is for
 * somewhere people go; syncing is something the app does, and giving it a
 * quarter of the bottom bar taught the reader that saving was their job.
 * Nobody opens a Sync tab in Todoist or Asana because neither has one.
 *
 * ⚠️ BUT A CONFLICT IS NEWS SOMEBODY HAS TO SEE, so this row carries the state
 * of it and the tab carries a dot. Burying a screen is fine; burying the one
 * thing on it that is addressed to a person is not, and the difference is
 * whether anything upstream says so.
 *
 * ⚠️ AND IT IS THE LAST ROW, NOT THE FIRST. Sync used to open this screen, so
 * the first thing anybody met under More was a machine's report of what the
 * network had been doing — while the questions somebody actually arrives with
 * are whose account this is and how the app looks. Those are above it now, and
 * the two rows that concern this HANDSET rather than this PERSON — sync, and
 * unpairing it — sit together at the foot. Nothing is hidden by the move: the
 * dot rides on the row and on the tab, so news is still seen without the top
 * of the screen being spent on silence.
 *
 * ⚠️ AND THE ROW IS A LIVE STATUS NOW, NOT A DOOR. It used to be a plain
 * "Sync" label that opened the Sync screen and only ever spoke up for a
 * conflict or a fault — everything else about syncing was too techy for
 * common readers to want a running commentary on. That held while the row
 * was silent by default; it stopped holding when testing showed people
 * genuinely want to know "did it save?" without a tap. So the row itself now
 * says where things stand, and it is a button wherever there is somewhere
 * useful to go — a conflict, a fault, writes still waiting, writes the server
 * refused for good, or no sync yet — all of which the Sync screen answers now
 * (owner: it lists refused writes too, dismissable there with Leave it).
 * Only the healthy and in-flight lines have no chevron: there is nothing
 * behind them but the same sentence again.
 */

import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, SectionHeading } from '../parts';
import { Glyph, ICON } from '../icons';
import { profile } from '@piju/core/wire/profile';
import { colour, space, text, themed } from '../theme';
import { RAIL_CLEARANCE } from '../surface';
import { openHref } from '../openHref';
import { AUTH_BASE_URL } from '../platform';
import { strings } from '../strings';
import { useApp, useView } from '../state';
import { syncScreen } from '@piju/core/view/sync';
import { clockLabel } from '@piju/core/when/format';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { focusLabels } from '@piju/ui/focus-labels';
import { tabBarLabels } from '@piju/ui/tab-bar-labels';

export function MoreScreen({
  onOpenSync, onOpenProfile, onOpenAppearance, onOpenFocus,
  onOpenGoogleCalendar, onOpenPhoneCalendars,
}: {
  onOpenSync: () => void;
  onOpenProfile: () => void;
  onOpenAppearance: () => void;
  onOpenGoogleCalendar: () => void;
  /** The phone's own calendars, read on this device (2026-09-25-phone-device-calendars.md, L18). */
  onOpenPhoneCalendars: () => void;
  /** A row opening the pushed Focus-settings screen (D22). */
  onOpenFocus: () => void;
}): React.ReactElement {
  const app = useApp();
  const focus = focusLabels(app.locale);
  const tabBar = tabBarLabels(app.locale);
  const view = useView((held) => syncScreen(held.db, held.today));

  // ⚠️ THE ACCOUNT IS FETCHED RATHER THAN READ OUT OF THE STORE, and it is the
  // one row on this screen that needs signal. `identity` holds who the reader
  // IS — the directory writes it on every sync — but not their address, which
  // is what tells one account from another on a phone paired twice; and this
  // screen is where somebody goes precisely because something is confusing.
  const account = useView(async (held) => {
    if (!held.transport) {
      return null;
    }

    try {
      return await profile(held.transport);
    } catch {
      return null;
    }
  });

  // ⚠️ A CONFLICT OUTRANKS EVERYTHING, because it is the only one of these a
  // person can answer; then a fault, then writes the server refused for good
  // (`lost` — "All synced" over those would be a lie), then being offline.
  // "Syncing…" is said only while a sync is actually running: held writes
  // with nothing in flight, or a phone that has never synced, is a line that
  // opens Sync — where Sync now is — not a spinner that never stops.
  const labels = surfaceLabels(app.locale).sync;
  const waiting = view?.waiting.length ?? 0;
  const needsYou = (view?.news.length ?? 0) > 0;

  const lastSync = (at: number): string => {
    const on = new Date(at);
    const time = clockLabel(`${String(on.getHours()).padStart(2, '0')}:${String(on.getMinutes()).padStart(2, '0')}`, app.clockFormat);

    return localDay(at) === app.today
      ? time
      : `${on.toLocaleString(app.locale, { day: 'numeric', month: 'short' })} ${time}`;
  };

  const status = needsYou
    ? { line: labels.needsYou, tone: colour.goldInk, onPress: onOpenSync }
    : app.trouble
      ? { line: app.trouble, tone: colour.brickInk, onPress: onOpenSync }
      : (view?.lost.length ?? 0) > 0
        // ⚠️ SYNC NOW, NOT INBOX (owner). A lost write used to be listed only
        // on the Inbox tab; it is the Sync page's own list now, dismissable
        // there with Leave it — this row opens the screen that actually
        // answers what it names.
        ? { line: labels.lost, tone: colour.brickInk, onPress: onOpenSync }
        : app.offline
          ? { line: labels.offline, tone: colour.goldInk, onPress: waiting > 0 ? onOpenSync : null }
          : app.syncing
            ? { line: labels.syncing, tone: colour.faint, onPress: null }
            : waiting > 0
              ? { line: labels.waiting(waiting), tone: colour.faint, onPress: onOpenSync }
              : app.syncedAt === null
                ? { line: labels.notYet, tone: colour.faint, onPress: onOpenSync }
                : { line: labels.allSynced(lastSync(app.syncedAt)), tone: colour.faint, onPress: null };

  return (
    <ScrollView style={styles.screen} contentInsetAdjustmentBehavior="automatic">
      <SectionHeading label={surfaceLabels(app.locale).account} />

      {/* ⚠️ THE PERSON, WHERE A SERVER ADDRESS USED TO BE. This row said
          "Paired to https://web.piju.app", which is the same overly-technical
          answer the pairing panel used to give: PiJu is one hosted product
          at one address, so the address tells nobody anything they did not
          already know. Whose account this is, is the question. */}
      <Pressable
        onPress={onOpenProfile}
        style={({ pressed }) => [styles.row, pressed ? { backgroundColor: colour.surface2 } : null]}
      >
        <View style={styles.rowText}>
          <Text style={text.card}>{account?.name ?? strings.profile}</Text>
          <Text style={text.small}>{account?.email ?? strings.profileUnknown}</Text>
        </View>
        <Glyph name="forward" size={ICON.inline} color={colour.faint} />
      </Pressable>

      {/* ⚠️ A ROW OF ITS OWN RATHER THAN A SWITCH ON THIS SCREEN. Theme and
          accent are a page because they are shared with the desk — what is
          being chosen is how the PRODUCT looks, not how this app looks — and a
          three-way choice plus eight swatches is not a row. */}
      <Pressable
        onPress={onOpenAppearance}
        style={({ pressed }) => [styles.row, pressed ? { backgroundColor: colour.surface2 } : null]}
      >
        <View style={styles.rowText}>
          <Text style={text.card}>{strings.appearance}</Text>
          <Text style={text.small}>{strings.appearanceBlurb}</Text>
        </View>
        <Glyph name="forward" size={ICON.inline} color={colour.faint} />
      </Pressable>

      <Pressable
        onPress={onOpenGoogleCalendar}
        style={({ pressed }) => [styles.row, pressed ? { backgroundColor: colour.surface2 } : null]}
        testID="more-open-google-calendar"
      >
        <View style={styles.rowText}>
          <Text style={text.card}>{surfaceLabels(app.locale).google.title}</Text>
          <Text style={text.small}>{surfaceLabels(app.locale).google.dateline}</Text>
        </View>
        <Glyph name="forward" size={ICON.inline} color={colour.faint} />
      </Pressable>

      <Pressable
        onPress={onOpenPhoneCalendars}
        style={({ pressed }) => [styles.row, pressed ? { backgroundColor: colour.surface2 } : null]}
        testID="more-open-phone-calendars"
      >
        <View style={styles.rowText}>
          <Text style={text.card}>{surfaceLabels(app.locale).phoneCalendars.title}</Text>
          <Text style={text.small}>{surfaceLabels(app.locale).phoneCalendars.dateline}</Text>
        </View>
        <Glyph name="forward" size={ICON.inline} color={colour.faint} />
      </Pressable>

      {/* ⚠️ ITS OWN "SETTINGS" SECTION, NOT ANOTHER ACCOUNT ROW (owner) — more
          device settings join it later. This one is a device setting — how
          long a run is, whether it logs time — not a fact about whose
          account this is. */}
      <SectionHeading label={tabBar.settings} />

      <Pressable
        onPress={onOpenFocus}
        style={({ pressed }) => [styles.row, pressed ? { backgroundColor: colour.surface2 } : null]}
        testID="more-open-focus"
      >
        <View style={styles.rowText}>
          <Text style={text.card}>{focus.focus}</Text>
          <Text style={text.small}>{focus.focusSettingsDateline}</Text>
        </View>
        <Glyph name="forward" size={ICON.inline} color={colour.faint} />
      </Pressable>

      {/* The guide lives on the public site: this phone holds no web session. English until piju.app lists a language. */}
      <Pressable
        onPress={() => openHref(`${AUTH_BASE_URL}/guide/`, app.serverUrl)}
        style={({ pressed }) => [styles.row, pressed ? { backgroundColor: colour.surface2 } : null]}
        testID="more-open-guide"
      >
        <View style={styles.rowText}>
          <Text style={text.card}>{strings.guide}</Text>
        </View>
        <Glyph name="forward" size={ICON.inline} color={colour.faint} />
      </Pressable>

      {/* ⚠️ LAST, BESIDE UNPAIR, BECAUSE IT IS ABOUT THE DEVICE. The question
          somebody comes to More with is whose account this is and how the
          app looks; both of those are above it, and the two rows that concern
          this handset rather than this person sit together at the foot. */}
      {status.onPress ? (
        <Pressable
          onPress={status.onPress}
          accessibilityRole="button"
          accessibilityLabel={status.line}
          accessibilityLiveRegion="polite"
          style={({ pressed }) => [styles.row, pressed ? { backgroundColor: colour.surface2 } : null]}
        >
          <View style={styles.rowText}>
            <Text style={[text.card, { color: status.tone }]}>{status.line}</Text>
          </View>
          <Glyph name="forward" size={ICON.inline} color={colour.faint} />
        </Pressable>
      ) : (
        <View
          style={styles.row}
          accessibilityLabel={status.line}
          accessibilityLiveRegion="polite"
        >
          <View style={styles.rowText}>
            <Text style={[text.card, { color: status.tone }]}>{status.line}</Text>
          </View>
        </View>
      )}

      <View style={styles.act}>
        <Text style={[text.small, styles.warn]}>{strings.unpairBlurb}</Text>
        <Button label={strings.unpair} onPress={() => void app.unpair()} />
      </View>

      <View style={styles.tail} />

    </ScrollView>
  );
}

/** The device's own calendar day for a timestamp, as `app.today` spells it. */
const localDay = (at: number): string => {
  const on = new Date(at);

  return `${on.getFullYear()}-${String(on.getMonth() + 1).padStart(2, '0')}-${String(on.getDate()).padStart(2, '0')}`;
};

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md + 2,
    backgroundColor: colour.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colour.line,
  },
  rowText: { flex: 1, gap: 2 },
  act: { padding: space.lg, gap: space.md },
  warn: {},
  tail: { height: RAIL_CLEARANCE },
}));
