/**
 * The Calendars tab: everything this product does with a calendar, in three
 * sections — the addresses it publishes (`feeds`), the addresses it reads
 * (`subscribe`), and the Google account it reads (`google`).
 *
 * ⚠️ THREE SECTIONS AND ONE TAB, AND THE SWITCH IS A NAVIGATION. They are one
 * question — "how does my work meet my calendar" — asked in three directions,
 * and only the section on screen is ever built by the server
 * (`CalendarFeedController::show()`). `onSection` is therefore a real move:
 * the Inertia screen visits `?section=…`, the dialog re-fetches the tab's JSON
 * with it. `role="tablist"` is deliberately NOT used, exactly as the Blade
 * refused it — a tab role promises a keyboard model (arrows move between tabs,
 * the panel is `aria-controls`-linked) that a set of navigations does not have.
 *
 * ⚠️ TIER A: `@piju/ui` primitives, `useTokens()`, no DOM, no class names, no
 * anchors. Everything on this tab that is genuinely a LINK — `webcal://`, "Add
 * to Google Calendar", and Google's own consent screen — arrives as a node
 * prop the web container built, because a consent screen cannot be fetched and
 * a Tier A component cannot render an anchor. See
 * dev-docs/2026-09-05-react-settings-dialog.md §3.5.
 *
 * ⚠️ EVERY SENTENCE ARRIVES FINISHED. Nothing here translates, formats a date,
 * interpolates a count or builds a URL: the controller does all of it, the
 * read-mostly rule in docs/handbook/frontend/react.md.
 *
 * ⚠️ THE PER-FEED AND PER-SUBSCRIPTION CARDS ARRIVE AS NODES, NOT AS ROWS.
 * Each one owns a form — a rename plus two switches — and a form is a
 * `useSettingsForm` call, which cannot be made inside a `.map()`. So the
 * container maps its rows into the Tier A `FeedCard`/`SubscriptionCard`
 * exported below, one small Tier B wrapper each, and hands the resulting list
 * here. The markup is still all Tier A; only the loop and its hooks are not.
 * The empty state is decided by `cards.length`, so a section can never draw a
 * hairline with nothing under it.
 */

import React from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { Chip } from '../system/Chip';
import { Choice } from '@piju/ui/components/system/Choice';
import { ConfirmPanel } from '../system/ConfirmPanel';
import { Field } from '@piju/ui/components/system/Field';
import { Heading, Hint } from '../system/Hint';
import { Notice } from '@piju/ui/components/system/Notice';
import { SecretLine } from './SecretLine';
import { Select, type SelectOption } from './Select';
import { SettingsGroup } from '@piju/ui/components/settings/SettingsGroup';
import { SectionTabs, type SectionTab } from '@piju/ui/components/settings/SectionTabs';
import { switchColours, Toggle } from '@piju/ui/components/settings/Toggle';

/**
 * The anchors `App\Services\TasksSettingsIndex` names for
 * `account-calendar-feeds`, and the only values `highlight` is ever given.
 *
 * ⚠️ ONE ENTRY, NOT THREE. The tab's other two index rows carry a `query`
 * (`section=feeds`, `section=subscribe`) and an EMPTY anchor, because those
 * sections have no heading to tone — the server draws one section at a time,
 * so choosing the right one is the whole of what the hit does. Only the Google
 * section has a heading, and `calendar-google` is the id the Blade gave it.
 */
export const HIGHLIGHTS: readonly string[] = ['calendar-google'];

/** One of the three sections, as the switcher draws it — the shared strip's own tab shape. */
export type CalendarSectionTab = SectionTab;

/** The words every section shares. */
export interface CalendarLabels {
  sections: string;
  save: string;
  copy: string;
  copied: string;
  confirmTitle: string;
  confirmCancel: string;
}

// ----------------------------------------------------------------- feeds

/** What one published address's own card draws, and the form on it. */
export interface FeedCardProps {
  name: string;
  summary: string;
  addressLabel: string;
  /**
   * Absent when the caller withholds the address — a bearer read never
   * carries `url`/`webcal`/`googleUrl` (A3 of dev-docs/2026-09-24-desktop-
   * settings-and-language.md). `browserFallback` draws in the address line
   * and its links' place when this is absent.
   */
  url?: string;
  subscribeHint: string;
  /** The webcal and "Add to Google Calendar" links — real links, so Tier B. */
  links?: React.ReactNode;
  copyLabel?: string;
  copiedLabel?: string;
  copied?: boolean;
  onCopy?: () => void;
  /** Drawn instead of the address line and its links when `url` is absent. */
  browserFallback?: React.ReactNode;
  nameLabel: string;
  includeCompletedLabel: string;
  timeBlocksLabel: string;
  timeBlocksHint: string;
  timeBlocksAvailable: boolean;
  values: { name: string; include_completed: boolean; include_time_blocks: boolean };
  errors: { name?: string };
  onName: (next: string) => void;
  onIncludeCompleted: (next: boolean) => void;
  onIncludeTimeBlocks: (next: boolean) => void;
  saveLabel: string;
  onSave: () => void;
  processing: boolean;
  regenerateLabel: string;
  regenerateHint: string;
  onRegenerate: () => void;
  revokeLabel: string;
  revokeConfirm: string;
  confirmTitle: string;
  confirmCancel: string;
  confirming: boolean;
  onAskRevoke: () => void;
  onRevoke: () => void;
  onCancelRevoke: () => void;
  /** Remounts the uncontrolled name field after a save that reset it. */
  resetKey?: number;
  testID?: string;
}

/** The words and the state of the "mint a new address" form. */
export interface FeedCreateProps {
  heading: string;
  kindLabel: string;
  kinds: SelectOption[];
  scopeLabel: string;
  scopes: SelectOption[];
  spaceLabel: string;
  spaces: SelectOption[];
  nameLabel: string;
  namePlaceholder: string;
  nameHint: string;
  includeCompletedLabel: string;
  includeCompletedHint: string;
  timeBlocksLabel: string;
  timeBlocksHint: string;
  timeBlocksAvailable: boolean;
  submitLabel: string;
  values: {
    kind: string;
    scope: string;
    space_id: string;
    name: string;
    include_completed: boolean;
    include_time_blocks: boolean;
  };
  errors: { kind?: string; scope?: string; space_id?: string; name?: string };
  onKind: (next: string) => void;
  onScope: (next: string) => void;
  onSpace: (next: string) => void;
  onName: (next: string) => void;
  onIncludeCompleted: (next: boolean) => void;
  onIncludeTimeBlocks: (next: boolean) => void;
  onSubmit: () => void;
  processing: boolean;
  resetKey?: number;
}

export interface FeedsSectionProps {
  intro: string;
  securityNote: string;
  empty: string;
  atLimit: boolean;
  limitReached: string;
  cards: React.ReactNode[];
  create: FeedCreateProps | null;
}

// ------------------------------------------------------------- subscribe

export interface SubscriptionCardProps {
  name: string;
  /** The address's HOST and nothing else — the rest of it is a credential. */
  host: string | null;
  /** What replaces the host after an APP_KEY rotation. */
  hostNote: string | null;
  synced: string;
  error: string | null;
  nameLabel: string;
  colourLabel: string;
  colours: string[];
  shownLabel: string;
  shownHint: string;
  values: { name: string; color: string; is_shown: boolean };
  errors: { name?: string; color?: string };
  onName: (next: string) => void;
  onColour: (next: string) => void;
  onShown: (next: boolean) => void;
  saveLabel: string;
  onSave: () => void;
  processing: boolean;
  refreshLabel: string;
  onRefresh: () => void;
  deleteLabel: string;
  deleteConfirm: string;
  confirmTitle: string;
  confirmCancel: string;
  confirming: boolean;
  onAskDelete: () => void;
  onDelete: () => void;
  onCancelDelete: () => void;
  resetKey?: number;
  testID?: string;
}

export interface SubscribeCreateProps {
  heading: string;
  urlLabel: string;
  urlPlaceholder: string;
  urlHint: string;
  nameLabel: string;
  nameHint: string;
  whereToFind: string;
  submitLabel: string;
  values: { url: string; name: string };
  errors: { url?: string; name?: string };
  onUrl: (next: string) => void;
  onName: (next: string) => void;
  onSubmit: () => void;
  processing: boolean;
  resetKey?: number;
}

export interface SubscribeSectionProps {
  intro: string;
  securityNote: string;
  empty: string;
  autoNote: string;
  atLimit: boolean;
  limitReached: string;
  cards: React.ReactNode[];
  create: SubscribeCreateProps | null;
}

// ---------------------------------------------------------------- google

export interface GoogleCalendarRow {
  id: number;
  name: string;
  colour: string | null;
  isShown: boolean;
  tag: string | null;
}

export interface GoogleAccountFacts {
  id: number;
  /** `''` for the one grant that arrived with no primary calendar — decision 2. */
  email: string;
  summary: string | null;
  usable: boolean;
  reconnectNeeded: string | null;
  error: string | null;
  calendars: GoogleCalendarRow[];
}

export interface GoogleSectionProps {
  heading: string;
  anchor: string;
  intro: string;
  configured: boolean;
  notConfigured: string | null;
  /** The first-connect / "link another" consent-screen link — Tier B, always. */
  connect?: React.ReactNode;
  /** One consent-screen link per account, keyed by id — same reason as `connect`. */
  reconnect?: (accountId: number) => React.ReactNode;
  accounts: GoogleAccountFacts[];
  /** The caption drawn over `connect` — worded to cover both "link the first
   *  one" and "link another" by the same button, since there is only one. */
  atLimit: boolean;
  atLimitNote: string | null;
  calendarsLabel: string;
  calendarsHint: string;
  calendarsSave: string;
  /** Every shown calendar id across every account, flat — contract decision 5. */
  shown: number[];
  onToggleCalendar: (id: number, next: boolean) => void;
  /** One Save for every calendar of every account — decision 5. */
  onSaveCalendars: () => void;
  savingCalendars: boolean;
  autoNote: string;
  refreshLabel: string;
  onRefresh: (accountId: number) => void;
  /**
   * Whether THIS account's own refresh request is still in flight.
   *
   * ⚠️ A PREDICATE, NOT A SINGLE ID. Two accounts can be mid-refresh at once
   * — press Refresh on one while the other is still in flight — and a single
   * `refreshingId` let the second press's own busy state overwrite the
   * first's, so whichever request's `finally` landed first re-enabled a
   * button whose OWN request was still running. The container tracks a set
   * of in-flight ids; this is that set, read one account at a time.
   */
  isRefreshing: (accountId: number) => boolean;
  disconnectLabel: string;
  disconnectConfirm: string;
  /** The one account whose disconnect panel is open, or none. */
  confirmingId: number | null;
  onAskDisconnect: (accountId: number) => void;
  onDisconnect: (accountId: number) => void;
  onCancelDisconnect: () => void;
  revokeNote: string;
}

export interface CalendarFeedsViewProps {
  section: string;
  sections: CalendarSectionTab[];
  labels: CalendarLabels;
  onSection: (key: string) => void;
  /** An anchor from HIGHLIGHTS: the block a settings-search hit meant. */
  highlight?: string;
  feeds?: FeedsSectionProps | null;
  subscribe?: SubscribeSectionProps | null;
  google?: GoogleSectionProps | null;
  testID?: string;
}

// ------------------------------------------------------------------- bits

/**
 * The colour a row wears, or the line token when nobody chose one.
 *
 * ⚠️ THE SERVER SENDS NULL RATHER THAN ITS OWN FALLBACK. Both `chipColour()`s
 * fall back to a CSS custom property, which a component with no cascade cannot
 * read — see `CalendarFeedController::hexOrNull()`.
 */
function Dot({ colour }: { colour: string | null }): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    dot: {
      width: 12,
      height: 12,
      borderRadius: 6,
      backgroundColor: colour ?? tokens['line-strong'],
    },
  });

  return <View style={styles.dot} />;
}

/**
 * The six-swatch colour picker the subscribe rows draw.
 *
 * ⚠️ SWATCHES, NOT A SELECT, and the Blade says why: six colours read as
 * colours, and a dropdown of colour NAMES does not.
 */
function Swatches(props: {
  label: string;
  colours: string[];
  value: string;
  onChange: (next: string) => void;
  testID?: string;
}): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    field: { gap: 6 },
    label: { fontFamily: tokens['font-sans'], fontSize: 12, fontWeight: 600, color: tokens.muted },
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    swatch: {
      width: 26,
      height: 26,
      borderRadius: 13,
      borderWidth: 2,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    chosen: { borderColor: tokens.ink },
  });

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{props.label}</Text>

      <View role="radiogroup" accessibilityLabel={props.label} style={styles.row}>
        {props.colours.map((colour) => {
          const chosen = colour === props.value;

          // ⚠️ NO HOVER. This dot is the Blade `.tasks-colour-swatch`
          // (app.css:10907) — `AccentSwatches.tsx`'s own docblock names it as
          // the nearer relative of that file's pill. Unlike the pill,
          // `.tasks-colour-swatch` carries only `:checked` and
          // `:focus-visible` rules; it never had a `:hover` to restate.
          return (
            <Pressable
              key={colour}
              role="radio"
              accessibilityLabel={colour}
              accessibilityState={{ checked: chosen }}
              onPress={() => props.onChange(colour)}
              testID={props.testID === undefined ? undefined : `${props.testID}-${colour}`}
              style={[styles.swatch, chosen && styles.chosen, { backgroundColor: colour }]}
            />
          );
        })}
      </View>
    </View>
  );
}

// -------------------------------------------------------------- feed card

/** One published address: what it answers with, and the form that changes it. */
export function FeedCard(props: FeedCardProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    stack: { gap: 12 },
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    hint: { fontFamily: tokens['font-sans'], fontSize: 12, color: tokens.muted, lineHeight: 16 },
  });

  const id = props.testID;

  return (
    <SettingsGroup title={props.name} hint={props.summary} testID={id}>
      <View style={styles.stack}>
        {props.url !== undefined ? (
          <>
            <SecretLine
              label={props.addressLabel}
              value={props.url}
              copyLabel={props.copyLabel ?? ''}
              copiedLabel={props.copiedLabel ?? ''}
              copied={props.copied ?? false}
              onCopy={props.onCopy ?? (() => undefined)}
              hint={props.subscribeHint}
              mono
              testID={id === undefined ? undefined : `${id}-address`}
            />

            {props.links !== undefined && <View style={styles.row}>{props.links}</View>}
          </>
        ) : props.browserFallback}

        <Field
          key={props.resetKey}
          label={props.nameLabel}
          defaultValue={props.values.name}
          maxLength={120}
          error={props.errors.name}
          onChangeText={props.onName}
          testID={id === undefined ? undefined : `${id}-name`}
        />

        <Toggle
          label={props.includeCompletedLabel}
          value={props.values.include_completed}
          onChange={props.onIncludeCompleted}
          testID={id === undefined ? undefined : `${id}-completed`}
        />

        {props.timeBlocksAvailable && (
          <Toggle
            label={props.timeBlocksLabel}
            hint={props.timeBlocksHint}
            value={props.values.include_time_blocks}
            onChange={props.onIncludeTimeBlocks}
            testID={id === undefined ? undefined : `${id}-blocks`}
          />
        )}

        <View style={styles.row}>
          <Button
            label={props.saveLabel}
            onPress={props.onSave}
            disabled={props.processing}
            testID={id === undefined ? undefined : `${id}-save`}
          />
          <Button
            label={props.regenerateLabel}
            tone="ghost"
            onPress={props.onRegenerate}
            testID={id === undefined ? undefined : `${id}-regenerate`}
          />
          <Button
            label={props.revokeLabel}
            tone="danger"
            onPress={props.onAskRevoke}
            testID={id === undefined ? undefined : `${id}-revoke`}
          />
        </View>

        <Text style={styles.hint}>{props.regenerateHint}</Text>

        <ConfirmPanel
          open={props.confirming}
          title={props.confirmTitle}
          body={props.revokeConfirm}
          confirmLabel={props.revokeLabel}
          cancelLabel={props.confirmCancel}
          danger
          onConfirm={props.onRevoke}
          onCancel={props.onCancelRevoke}
          testID={id === undefined ? undefined : `${id}-revoke-confirm`}
        />
      </View>
    </SettingsGroup>
  );
}

// ------------------------------------------------------ subscription card

/** One subscribed calendar: its host, its colour, and whether it is drawn. */
export function SubscriptionCard(props: SubscriptionCardProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    stack: { gap: 12 },
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    hostRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    host: { fontSize: 12, fontFamily: tokens['font-mono'], color: tokens['ink-soft'] },
    unreadable: { fontFamily: tokens['font-sans'], fontSize: 12, color: tokens['brick-ink'] },
    quiet: { fontFamily: tokens['font-sans'], fontSize: 12, color: tokens.muted, lineHeight: 16 },
  });

  const id = props.testID;

  return (
    <SettingsGroup title={props.name} testID={id}>
      <View style={styles.stack}>
        <View style={styles.hostRow}>
          <Dot colour={props.values.color === '' ? null : props.values.color} />

          {props.host !== null && <Text style={styles.host}>{props.host}</Text>}

          {props.hostNote !== null && (
            <Text style={styles.unreadable} testID={id === undefined ? undefined : `${id}-unreadable`}>
              {props.hostNote}
            </Text>
          )}

          <Text style={styles.quiet}>{props.synced}</Text>
        </View>

        {props.error !== null && (
          <Notice tone="warning" testID={id === undefined ? undefined : `${id}-error`}>
            {props.error}
          </Notice>
        )}

        <Field
          key={props.resetKey}
          label={props.nameLabel}
          defaultValue={props.values.name}
          maxLength={120}
          error={props.errors.name}
          onChangeText={props.onName}
          testID={id === undefined ? undefined : `${id}-name`}
        />

        <Swatches
          label={props.colourLabel}
          colours={props.colours}
          value={props.values.color}
          onChange={props.onColour}
          testID={id === undefined ? undefined : `${id}-colour`}
        />

        <Toggle
          label={props.shownLabel}
          hint={props.shownHint}
          value={props.values.is_shown}
          onChange={props.onShown}
          testID={id === undefined ? undefined : `${id}-shown`}
        />

        <View style={styles.row}>
          <Button
            label={props.saveLabel}
            onPress={props.onSave}
            disabled={props.processing}
            testID={id === undefined ? undefined : `${id}-save`}
          />
          <Button
            label={props.refreshLabel}
            tone="ghost"
            onPress={props.onRefresh}
            testID={id === undefined ? undefined : `${id}-refresh`}
          />
          <Button
            label={props.deleteLabel}
            tone="ghost"
            onPress={props.onAskDelete}
            testID={id === undefined ? undefined : `${id}-delete`}
          />
        </View>

        <ConfirmPanel
          open={props.confirming}
          title={props.confirmTitle}
          body={props.deleteConfirm}
          confirmLabel={props.deleteLabel}
          cancelLabel={props.confirmCancel}
          danger
          onConfirm={props.onDelete}
          onCancel={props.onCancelDelete}
          testID={id === undefined ? undefined : `${id}-delete-confirm`}
        />
      </View>
    </SettingsGroup>
  );
}

// ---------------------------------------------------------------- sections

function FeedsSection({ feeds }: { feeds: FeedsSectionProps }): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    stack: { gap: 14 },
    intro: { fontFamily: tokens['font-sans'], fontSize: 13, color: tokens.muted, lineHeight: 18 },
    quiet: { fontFamily: tokens['font-sans'], fontSize: 13, color: tokens.muted, lineHeight: 18 },
  });

  const create = feeds.create;

  return (
    <View style={styles.stack} testID="calendar-feeds-section">
      <Text style={styles.intro}>{feeds.intro}</Text>

      {/* ⚠️ A WARNING, NOT A HINT. Everything else on this section is
          reversible; pasting one of these addresses somewhere public is not,
          short of re-issuing it. */}
      <Notice tone="warning" testID="calendar-feeds-warning">
        {feeds.securityNote}
      </Notice>

      {feeds.cards.length === 0 && (
        <Text style={styles.quiet} testID="calendar-feeds-empty">
          {feeds.empty}
        </Text>
      )}

      {feeds.cards}

      {feeds.atLimit && (
        <Text style={styles.quiet} testID="calendar-feeds-limit">
          {feeds.limitReached}
        </Text>
      )}

      {create !== null && (
        <SettingsGroup title={create.heading} testID="calendar-feeds-new">
          <View style={styles.stack}>
            <Choice
              label={create.kindLabel}
              value={create.values.kind}
              options={create.kinds}
              onChange={create.onKind}
              testID="calendar-feeds-new-kind"
            />

            {/* The vanilla's `data-feed-when` pair, decided here instead: one
                question is asked, never both, and never one that is empty. */}
            {create.values.kind === 'space' ? (
              <Select
                label={create.spaceLabel}
                value={create.values.space_id}
                options={create.spaces}
                onChange={create.onSpace}
                error={create.errors.space_id}
                testID="calendar-feeds-new-space"
              />
            ) : (
              <Select
                label={create.scopeLabel}
                value={create.values.scope}
                options={create.scopes}
                onChange={create.onScope}
                error={create.errors.scope}
                testID="calendar-feeds-new-scope"
              />
            )}

            <Field
              key={create.resetKey}
              label={create.nameLabel}
              defaultValue={create.values.name}
              placeholder={create.namePlaceholder}
              hint={create.nameHint}
              maxLength={120}
              error={create.errors.name}
              onChangeText={create.onName}
              testID="calendar-feeds-new-name"
            />

            <Toggle
              label={create.includeCompletedLabel}
              hint={create.includeCompletedHint}
              value={create.values.include_completed}
              onChange={create.onIncludeCompleted}
              testID="calendar-feeds-new-completed"
            />

            {/* ⚠️ UNTICKED, ALWAYS, AND ONLY WHERE THE SAVE CAN HONOUR IT. A
                block goes out OPAQUE, so ticking this makes the reader show as
                BUSY to anybody checking their availability — never something a
                form should arrive pre-agreeing to. And on an instance whose
                deploy ran the code and not the migration there is no column to
                write, so there is no box either. */}
            {create.timeBlocksAvailable && (
              <Toggle
                label={create.timeBlocksLabel}
                hint={create.timeBlocksHint}
                value={create.values.include_time_blocks}
                onChange={create.onIncludeTimeBlocks}
                testID="calendar-feeds-new-blocks"
              />
            )}

            <Button
              label={create.submitLabel}
              onPress={create.onSubmit}
              disabled={create.processing}
              testID="calendar-feeds-new-submit"
            />
          </View>
        </SettingsGroup>
      )}
    </View>
  );
}

function SubscribeSection({ subscribe }: { subscribe: SubscribeSectionProps }): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    stack: { gap: 14 },
    intro: { fontFamily: tokens['font-sans'], fontSize: 13, color: tokens.muted, lineHeight: 18 },
    quiet: { fontFamily: tokens['font-sans'], fontSize: 13, color: tokens.muted, lineHeight: 18 },
  });

  const create = subscribe.create;

  return (
    <View style={styles.stack} testID="calendar-subscribe-section">
      <Text style={styles.intro}>{subscribe.intro}</Text>

      <Notice tone="warning" testID="calendar-subscribe-warning">
        {subscribe.securityNote}
      </Notice>

      {subscribe.cards.length === 0 && (
        <Text style={styles.quiet} testID="calendar-subscribe-empty">
          {subscribe.empty}
        </Text>
      )}

      {subscribe.cards}

      <Text style={styles.quiet}>{subscribe.autoNote}</Text>

      {subscribe.atLimit && (
        <Text style={styles.quiet} testID="calendar-subscribe-limit">
          {subscribe.limitReached}
        </Text>
      )}

      {create !== null && (
        <SettingsGroup title={create.heading} testID="calendar-subscribe-new">
          <View style={styles.stack}>
            {/* ⚠️ NO REFILL FROM THE SERVER, EVER. The address is a bearer
                credential; the Blade refused `old('url')` and a prop would be
                worse — an Inertia page's props live in the page's own script
                block and in history state. What the reader typed stays in this
                field because they typed it, and nowhere else. */}
            <Field
              key={create.resetKey === undefined ? 'url' : `url-${create.resetKey}`}
              label={create.urlLabel}
              defaultValue={create.values.url}
              placeholder={create.urlPlaceholder}
              hint={create.urlHint}
              error={create.errors.url}
              autoComplete="off"
              onChangeText={create.onUrl}
              testID="calendar-subscribe-new-url"
            />

            <Field
              key={create.resetKey === undefined ? 'name' : `name-${create.resetKey}`}
              label={create.nameLabel}
              defaultValue={create.values.name}
              hint={create.nameHint}
              maxLength={120}
              error={create.errors.name}
              onChangeText={create.onName}
              testID="calendar-subscribe-new-name"
            />

            <Hint>{create.whereToFind}</Hint>

            <Button
              label={create.submitLabel}
              onPress={create.onSubmit}
              disabled={create.processing}
              testID="calendar-subscribe-new-submit"
            />
          </View>
        </SettingsGroup>
      )}
    </View>
  );
}

function GoogleSection({
  google,
  labels,
  toned,
}: {
  google: GoogleSectionProps;
  labels: CalendarLabels;
  toned: boolean;
}): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    stack: { gap: 14 },
    toned: {
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.accent,
      backgroundColor: tokens['accent-tint'],
      padding: 12,
    },
    intro: { fontFamily: tokens['font-sans'], fontSize: 13, color: tokens.muted, lineHeight: 18 },
    note: { fontFamily: tokens['font-sans'], fontSize: 12, color: tokens.muted, lineHeight: 16 },
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    calendarRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBlock: 8 },
    calendarName: { flexGrow: 1, flexShrink: 1, fontFamily: tokens['font-sans'], fontSize: 13, color: tokens.ink },
    label: { fontFamily: tokens['font-sans'], fontSize: 12, fontWeight: 600, color: tokens.muted },
  });

  // At least one account with at least one calendar: the single Save this
  // whole section shares (decision 5 — one Save for every calendar of every
  // account) is drawn once, after the last account, never floating above
  // nothing.
  const anyCalendars = google.accounts.some((account) => account.calendars.length > 0);
  // `autoNote`/`revokeNote` describe a linked account, not an empty section —
  // a reader who has connected nothing yet has nothing that refreshes itself
  // and nothing a disconnect could reach.
  const hasAccounts = google.accounts.length > 0;

  return (
    // ⚠️ THE TONE IS ITS OWN ELEMENT, so "the hit lit the right block" is a
    // fact a test can read rather than a class name it has to guess at — plan
    // §8: the anchor scroll is dropped and the highlight is what was kept, so
    // it has to be checkable.
    <View style={toned ? styles.toned : undefined} testID={toned ? 'calendar-google-highlight' : undefined}>
      <View style={styles.stack} testID="calendar-google-section">
        <Heading label={google.heading} />

        <Text style={styles.intro}>{google.intro}</Text>

        {/* ⚠️ A STATE, NOT AN ERROR. An instance whose superadmin never set up
            an OAuth client is a supported instance; what it must not do is
            offer a button that cannot work. */}
        {google.notConfigured !== null && (
          <Text style={styles.note} testID="calendar-google-unconfigured">
            {google.notConfigured}
          </Text>
        )}

        {/* ⚠️ ONE CARD PER ACCOUNT, NOT ONE CARD FOR THE READER. A different
            email is a different row (contract decision 1); each keeps its own
            warnings, its own calendars and its own Refresh/Reconnect/Disconnect
            rather than sharing the one card a single-account page drew. */}
        {google.accounts.map((account) => (
          <SettingsGroup
            key={account.id}
            title={account.email === '' ? google.heading : account.email}
            hint={account.summary ?? undefined}
            testID={`calendar-google-account-${account.id}`}
          >
            <View style={styles.stack}>
              {/* ⚠️ A GRANT THAT IS GONE HAS TO BE LOUD. A calendar that
                  quietly stops updating looks exactly like a calendar with
                  nothing on it, and the reader plans a week against the
                  difference. */}
              {account.reconnectNeeded !== null && (
                <Notice tone="warning" testID={`calendar-google-reconnect-needed-${account.id}`}>
                  {account.reconnectNeeded}
                </Notice>
              )}

              {account.error !== null && (
                <Notice tone="warning" testID={`calendar-google-error-${account.id}`}>
                  {account.error}
                </Notice>
              )}

              {account.calendars.length > 0 && (
                <View style={styles.stack}>
                  <Text style={styles.label}>{google.calendarsLabel}</Text>

                  {account.calendars.map((calendar) => (
                    <View key={calendar.id} style={styles.calendarRow}>
                      <Dot colour={calendar.colour} />
                      <Text style={styles.calendarName}>{calendar.name}</Text>
                      {calendar.tag !== null && <Chip label={calendar.tag} muted />}
                      {/* ⚠️ IT STILL WAITS FOR SAVE, like every switch on a
                          settings page here: the shape says "on or off", not
                          "this takes effect on the press". */}
                      <Switch
                        value={google.shown.includes(calendar.id)}
                        onValueChange={(next) => google.onToggleCalendar(calendar.id, next)}
                        accessibilityLabel={calendar.name}
                        {...switchColours(tokens, undefined)}
                        testID={`calendar-google-calendar-${calendar.id}`}
                      />
                    </View>
                  ))}
                </View>
              )}

              <View style={styles.row}>
                {account.usable && (
                  <Button
                    label={google.refreshLabel}
                    tone="ghost"
                    onPress={() => google.onRefresh(account.id)}
                    disabled={google.isRefreshing(account.id)}
                    testID={`calendar-google-refresh-${account.id}`}
                  />
                )}

                {/* ⚠️ THE SAME GUARD `connect` GETS, BELOW. An instance whose
                    OAuth client was removed AFTER accounts were linked still
                    has rows here — `configured` is about the client, not
                    about whether a grant already exists — and a Reconnect
                    link with no client behind it lands on a flash saying so,
                    which is worse than not offering the button at all. */}
                {google.configured && google.reconnect !== undefined && google.reconnect(account.id)}

                <Button
                  label={google.disconnectLabel}
                  tone="ghost"
                  onPress={() => google.onAskDisconnect(account.id)}
                  testID={`calendar-google-disconnect-${account.id}`}
                />
              </View>

              <ConfirmPanel
                open={google.confirmingId === account.id}
                title={labels.confirmTitle}
                body={google.disconnectConfirm}
                confirmLabel={google.disconnectLabel}
                cancelLabel={labels.confirmCancel}
                danger
                onConfirm={() => google.onDisconnect(account.id)}
                onCancel={google.onCancelDisconnect}
                testID={`calendar-google-disconnect-confirm-${account.id}`}
              />
            </View>
          </SettingsGroup>
        ))}

        {/* ⚠️ SECTION-LEVEL SENTENCES, NOT PER ACCOUNT. `calendarsHint`
            literally reads "across every account you have linked" — a
            statement about the SECTION, not about the card it used to sit
            in — and `autoNote`/`revokeNote` are just as true of the whole
            Google integration. Drawing them inside the accounts `.map()`
            meant five linked accounts printed each sentence five times.
            They sit here, beside the one Save these calendars share, in the
            same order they read in when there was only ever one account:
            what the ticked list means, that it looks after itself, then —
            after the action that touches it — what disconnecting does not
            do. */}
        {anyCalendars && (
          <Text style={styles.note} testID="calendar-google-calendars-hint">
            {google.calendarsHint}
          </Text>
        )}

        {hasAccounts && (
          <Text style={styles.note} testID="calendar-google-auto-note">
            {google.autoNote}
          </Text>
        )}

        {/* ⚠️ ONE SAVE, UNDER THE LAST ACCOUNT, NEVER PER ACCOUNT. The posted
            ids are re-scoped against every account the reader owns and every
            calendar not named is switched off — contract decision 5 — so
            splitting this button per card would suggest a save that only
            reaches its own account, which is not what pressing it does. */}
        {anyCalendars && (
          <Button
            label={google.calendarsSave}
            onPress={google.onSaveCalendars}
            disabled={google.savingCalendars}
            testID="calendar-google-calendars-save"
          />
        )}

        {/* ⚠️ WHAT DISCONNECTING DOES NOT DO. Deleting our copy of the token
            is all this application can do; the grant itself lives in the
            reader's Google account. True of every account at once, so it
            reads once, after the action it qualifies — same place it sat
            relative to each card's own Disconnect button before this was
            hoisted. */}
        {hasAccounts && (
          <Text style={styles.note} testID="calendar-google-revoke-note">
            {google.revokeNote}
          </Text>
        )}

        {/* ⚠️ THE SAME LINK, WHETHER THIS IS THE FIRST ACCOUNT OR ANOTHER ONE.
            There is only one consent screen and only one `connectUrl` —
            Google resolves which email came back, and the service decides
            whether that adds a row or updates one in place (decision 1).
            ⚠️ AND ITS WORDS ARE TIER B'S, NOT A CAPTION ABOVE IT. "Connect
            Google Calendar" and "Link another Google account" are the same
            control saying which of the two it is; drawn as a label over the
            button they read as two things, and the first-ever connect is
            captioned "another" when there is no other. */}
        {google.configured && !google.atLimit && google.connect !== undefined && (
          <View style={styles.row}>{google.connect}</View>
        )}

        {/* ⚠️ THE CAP READS AS A STATE, NOT A DEAD END. `GoogleAccount::
            MAX_PER_USER` accounts are already linked; the note says so instead
            of just hiding the button with no explanation. */}
        {google.atLimit && google.atLimitNote !== null && (
          <Text style={styles.note} testID="calendar-google-limit">
            {google.atLimitNote}
          </Text>
        )}
      </View>
    </View>
  );
}

// -------------------------------------------------------------------- view

export function CalendarFeedsView(props: CalendarFeedsViewProps): React.ReactElement {
  const styles = StyleSheet.create({
    page: { gap: 16 },
  });

  const toned = props.highlight !== undefined && HIGHLIGHTS.includes(props.highlight);

  return (
    <View style={styles.page} testID={props.testID ?? 'calendar-feeds-view'}>
      <SectionTabs
        sections={props.sections}
        current={props.section}
        onSelect={props.onSection}
        ariaLabel={props.labels.sections}
        testIDPrefix="calendar-section"
      />

      {props.feeds !== undefined && props.feeds !== null && <FeedsSection feeds={props.feeds} />}

      {props.subscribe !== undefined && props.subscribe !== null && <SubscribeSection subscribe={props.subscribe} />}

      {props.google !== undefined && props.google !== null && (
        <GoogleSection google={props.google} labels={props.labels} toned={toned} />
      )}
    </View>
  );
}
