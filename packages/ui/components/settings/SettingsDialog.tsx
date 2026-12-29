/**
 * The settings dialog's own contents: the rail, the pane head and the pane's
 * three states — everything `settings-modal.blade.php` drew inside
 * `.tasks-settings-dialog`, minus the modal chrome itself.
 *
 * ⚠️ TIER A. See plan `dev-docs/2026-09-05-react-settings-dialog.md` §3.2:
 * the *overlay* — the portal, the fixed backdrop, `role="dialog"` +
 * `aria-modal`, the focus trap, ESC, body scroll lock — is
 * `resources/js/web/settings/Host.tsx`'s job, Tier B, because
 * `position:'fixed'` is a hard refusal in `@piju/ui`'s `StyleSheet.create`
 * (`packages/ui/style.ts`). This component draws its own box with
 * `position:'absolute'`/`overflow`/`zIndex` freely — none of those are
 * refused — but never `'fixed'` or `'sticky'`, and never a backdrop: the
 * host wraps it.
 *
 * ⚠️ THE ONLY STATE THIS COMPONENT OWNS IS THE SEARCH DRAFT. `tabs`,
 * `current`, `state` and everything else are props the host computed;
 * `term` lives here because nothing outside this component's own render
 * needs to read a half-typed search box.
 *
 * ⚠️ A CALLBACK, NEVER A `pageHref`. `onOpenPage(href)` and `onOpenInPage()`
 * both hand a Tier B container a string or nothing at all — this component
 * never calls `window.location` or renders an `<a>`, both of which
 * `TierAStaysPortableTest` refuses outright.
 *
 * ⚠️ `narrow`/`paneShown`/`onBack` ARE THE PHONE LAYOUT. Below 641px the rail
 * and the pane no longer fit side by side (measured: `scrollWidth` 2010px in
 * a 327px overlay), so `narrow` (the host's `matchMedia` reading) switches
 * this component to showing exactly one of the rail or the pane at a time,
 * full width, never both — `paneShown` (the host's own state, true once a
 * tab is open) says which. The pane head then grows a back control, before
 * the title, that hands control back to the rail via `onBack`. Search stays
 * exactly as it is today: it lives in the rail, so a narrow reader searching
 * is a reader looking at the rail (`paneShown` false), same component, same
 * behaviour. None of this touches the wide layout — `narrow` defaults to
 * `false`, and at that default every branch below collapses to what this
 * component already drew.
 */

import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from '@piju/ui';

import { search, type SearchEntry } from '@piju/core/settings/search';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { TextLink } from '../system/TextLink';
import { SettingsRail, type SettingsRailSection, type SettingsRailTab } from './SettingsRail';

export interface SettingsDialogHead {
  title: string;
  dateline: string | null;
}

export interface SettingsDialogLabels {
  searchLabel: string;
  searchPlaceholder: string;
  noHits: string;
  close: string;
  openInPage: string;
  loading: string;
  failed: string;
  retry: string;
  /** The narrow-layout pane head's way back to the rail. */
  back: string;
}

export type SettingsDialogState = 'ready' | 'loading' | 'failed';

/**
 * Icon nodes for the pane head's own actions, supplied by a Tier B
 * container the same way `SettingsRailTab.icon` already is — this component
 * never picks an icon set itself. Present or absent per action
 * independently: leaving one out keeps that action drawn exactly as it is
 * today (the labelled `Button` for `close`, the underlined `TextLink` for
 * `openInPage`).
 */
export interface SettingsDialogIcons {
  close?: React.ReactNode;
  openInPage?: React.ReactNode;
  /** The magnifier inside the rail's search box. See `SettingsRailSearch.icon`. */
  search?: React.ReactNode;
}

export interface SettingsDialogProps {
  sections: SettingsRailSection[];
  tabs: SettingsRailTab[];
  current: string | null;
  index: SearchEntry[];
  head: SettingsDialogHead;
  state: SettingsDialogState;
  labels: SettingsDialogLabels;
  /** Icon nodes for the pane head's close / open-in-page actions. See `SettingsDialogIcons`. */
  icons?: SettingsDialogIcons;
  onSelect: (tabKey: string, opts?: { query?: string; anchor?: string }) => void;
  onOpenPage: (href: string) => void;
  /** Absent: no "open as a page" — a host with no page to open (the desktop). */
  onOpenInPage?: () => void;
  onClose: () => void;
  onRetry: () => void;
  /** The phone layout: the rail and the pane show one at a time, never side by side. Default `false`. */
  narrow?: boolean;
  /** Narrow mode only: the pane (`true`) or the rail (`false`) is the one showing. Ignored when `narrow` is falsy. Default `true`. */
  paneShown?: boolean;
  /** Narrow mode's back control, in the pane head. Ignored when `narrow` is falsy. */
  onBack?: () => void;
  children?: React.ReactNode;
  testID?: string;
}

export function SettingsDialog(props: SettingsDialogProps): React.ReactElement {
  const tokens = useTokens();
  const [term, setTerm] = useState('');
  const narrow = props.narrow ?? false;
  const paneShown = props.paneShown ?? true;
  const showRail = !narrow || !paneShown;
  const showPane = !narrow || paneShown;

  // ⚠️ LITERAL TRUTHINESS, NOT A TRIMMED CHECK — a whitespace-only term is
  // "searching, nothing found" here (an empty `hits` array from `search`,
  // which already treats a blank term as no match), not "not searching".
  // `SettingsRail` tells the two apart by `hits === null` versus `hits.length
  // === 0`, never by re-reading `term` itself.
  const hits = term ? search(props.index, term) : null;

  const handleHit = (entry: SearchEntry): void => {
    if (entry.kind === 'tab') {
      props.onSelect(entry.tab, { query: entry.query, anchor: entry.anchor });
      setTerm('');
    } else {
      props.onOpenPage(entry.href);
    }
  };

  const styles = StyleSheet.create({
    dialog: {
      flexDirection: 'row',
      gap: 20,
      overflow: 'hidden',
    },
    pane: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      gap: 14,
    },
    // Narrow mode only: wraps the rail so it takes the full row's width when
    // it is the only child shown — the pane already does this on its own via
    // `flexGrow` above, since it is a single flex item in a row either way.
    railWrap: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
    },
    headRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 12,
    },
    // The narrow head is two rows — the way back and the actions on one, the
    // title and dateline on their own — because a 327px row holding a back
    // control, a title, "open as a page" and "close" squeezed the title into
    // a column one word wide (browser QA, 2026-09-06).
    headNarrow: {
      gap: 8,
    },
    headTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },
    backButton: {
      paddingBlock: 4,
      paddingInline: 4,
    },
    backLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      fontWeight: 600,
      color: tokens.accent,
    },
    headText: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      gap: 2,
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 17,
      fontWeight: 700,
      color: tokens.ink,
    },
    dateline: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      color: tokens.muted,
    },
    headActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    // The icon-only close control, in place of the labelled `Button` — same
    // ghost tone `Button`'s own `tone="ghost"` draws with, sized to a fixed
    // 32×32 hit area regardless of the icon node's own dimensions.
    closeIconButton: {
      width: 32,
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      backgroundColor: tokens.surface,
      borderColor: tokens['line-strong'],
    },
    // `.tasks-settings-page:hover, .tasks-settings-close:hover { color: var(--ink) }`
    // (deleted alongside the settings modal — `git show
    // 8cb4aebc^:resources/css/app.css`) reaches the icon here by inheritance,
    // the same way `TrashRow.tsx`'s `purge` colours its icon: `Dialog.tsx`
    // hands both actions a bare `<i className="fas …" />` with no colour of
    // its own (`icons={{ close: <i className="fas fa-xmark" … /> }}`), so a
    // `color` set on the wrapping `Pressable` is the only lever this file has.
    closeIconButtonHovered: {
      color: tokens.ink,
    },
    // The icon-and-label "open as a page" control, in place of the
    // underlined `TextLink` — same accent colour, no underline.
    openInPageIconButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    // Same rule as `closeIconButtonHovered` above; it reaches this control's
    // own icon the same way, by inheritance. It does NOT reach
    // `openInPageIconLabel` below — that `Text` already names its own
    // `color: tokens.accent`, which (like `TrashView.tsx`'s `bulkGhostText`)
    // wins over anything inherited from its parent, so the label stays
    // accent-coloured under the pointer. Blade had no separate colour for its
    // own label either, only one rule over the whole link — the difference
    // here is this port's own accent-coloured label, not a hover this misses.
    openInPageIconButtonHovered: {
      color: tokens.ink,
    },
    openInPageIconLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      fontWeight: 600,
      color: tokens.accent,
    },
    body: {
      flexGrow: 1,
    },
    state: {
      alignItems: 'center',
      gap: 12,
      paddingBlock: 32,
    },
    stateText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
    },
  });

  const rail = (
    <SettingsRail
      sections={props.sections}
      tabs={props.tabs}
      current={props.current}
      onSelect={(tabKey) => props.onSelect(tabKey)}
      search={{
        term,
        onChange: setTerm,
        placeholder: props.labels.searchPlaceholder,
        label: props.labels.searchLabel,
        icon: props.icons?.search,
      }}
      hits={hits}
      onHit={handleHit}
      noHitsLabel={props.labels.noHits.replace(':term', term)}
      testID={props.testID === undefined ? undefined : `${props.testID}-rail`}
    />
  );

  const headText = (
    <View style={styles.headText}>
      <Text style={styles.title}>{props.head.title}</Text>
      {props.head.dateline !== null && <Text style={styles.dateline}>{props.head.dateline}</Text>}
    </View>
  );

  const openInPageAction =
    props.onOpenInPage === undefined ? null : props.icons?.openInPage !== undefined ? (
      <Pressable
        onPress={props.onOpenInPage}
        accessibilityLabel={props.labels.openInPage}
        style={({ hovered }) => [styles.openInPageIconButton, hovered && styles.openInPageIconButtonHovered]}
        testID={props.testID === undefined ? undefined : `${props.testID}-open-in-page`}
      >
        {props.icons.openInPage}
        <Text style={styles.openInPageIconLabel}>{props.labels.openInPage}</Text>
      </Pressable>
    ) : (
      <TextLink label={props.labels.openInPage} onPress={props.onOpenInPage} />
    );

  const closeAction =
    props.icons?.close !== undefined ? (
      <Pressable
        onPress={props.onClose}
        accessibilityLabel={props.labels.close}
        style={({ hovered }) => [styles.closeIconButton, hovered && styles.closeIconButtonHovered]}
        testID={props.testID === undefined ? undefined : `${props.testID}-close`}
      >
        {props.icons.close}
      </Pressable>
    ) : (
      <Button
        label={props.labels.close}
        tone="ghost"
        onPress={props.onClose}
        testID={props.testID === undefined ? undefined : `${props.testID}-close`}
      />
    );

  const headActions = (
    <View style={styles.headActions}>
      {openInPageAction}
      {closeAction}
    </View>
  );

  return (
    <View style={styles.dialog} testID={props.testID}>
      {showRail && (narrow ? <View style={styles.railWrap}>{rail}</View> : rail)}

      {showPane && (
        <View style={styles.pane}>
          {narrow ? (
            <View style={styles.headNarrow}>
              <View style={styles.headTop}>
                {/* ⚠️ NO HOVER. `narrow`/`onBack` are the phone layout this
                    file's own docblock describes — Blade's mobile rail never
                    put the rail and the pane one at a time behind a back
                    control at all (it kept both, the rail as a horizontal
                    strip above the pane: `.tasks-settings-modal
                    .tasks-settings-rail` under `@media (max-width: 640px)`).
                    There is no Blade twin for this control to restate. */}
                <Pressable
                  onPress={props.onBack}
                  accessibilityLabel={props.labels.back}
                  style={styles.backButton}
                  testID={props.testID === undefined ? undefined : `${props.testID}-back`}
                >
                  <Text style={styles.backLabel}>{props.labels.back}</Text>
                </Pressable>
                {headActions}
              </View>
              {headText}
            </View>
          ) : (
            <View style={styles.headRow}>
              {headText}
              {headActions}
            </View>
          )}

          {props.state === 'loading' && (
            <View style={styles.state} testID={props.testID === undefined ? undefined : `${props.testID}-loading`}>
              <Text style={styles.stateText}>{props.labels.loading}</Text>
            </View>
          )}

          {props.state === 'failed' && (
            <View style={styles.state} testID={props.testID === undefined ? undefined : `${props.testID}-failed`}>
              <Text style={styles.stateText}>{props.labels.failed}</Text>
              <Button label={props.labels.retry} onPress={props.onRetry} />
            </View>
          )}

          {props.state === 'ready' && (
            <ScrollView style={styles.body} testID={props.testID === undefined ? undefined : `${props.testID}-body`}>
              {props.children}
            </ScrollView>
          )}
        </View>
      )}
    </View>
  );
}
