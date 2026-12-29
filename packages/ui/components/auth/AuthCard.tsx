/**
 * The card every screen on the sign-in host draws inside —
 * `auth/layout.blade.php`'s `<main class="card">…</main>`, as a component.
 * The mark and the product name, the lead heading, the one `role="alert"`
 * failure box, the `role="status"` notice, the screen's own content, an
 * optional line below it, and the language switch beneath everything — the
 * same order the Blade layout draws them in.
 *
 * See `dev-docs/2026-09-06-pijuapp-phase7-sign-in-host-and-public-pages.md`
 * §3.4/§4 for the shape and §3.5 for why this reads only `useTokens()`.
 *
 * ⚠️ THE FRAME LIVES HERE, THE WIDTH DOES NOT. `inertia-auth.blade.php`'s own
 * inline `<style>` is short on purpose — the reset, the body's centring, and
 * one `#app { width: 100%; max-width: 380px }` — because this component draws
 * the card's border, background and radius itself, from `useTokens()`, the
 * same way every other Tier A view does. There is no `.card` class anywhere
 * near this file for that reason. But the box React mounts into is the body's
 * only flex item, and a flex item with `width: auto` is MAX-CONTENT sized —
 * against which the `width: '100%'` below resolves to `auto` in turn. So the
 * two rules are one contract: delete the root view's and this card measures
 * its own longest sentence instead of the viewport, differently on every
 * screen and in every language.
 *
 * ⚠️ AND NO SHADOW, WHICH `.card` HAD (`box-shadow: var(--shadow-md)`).
 * `@piju/ui`'s `StyleSheet` refuses `boxShadow`, and react-native-web's own
 * `shadow*` props are deprecated on the web; `ui/system/StatCard` records the
 * same trade. The border carries the card's edge alone.
 *
 * ⚠️ ONE ERROR STRING, NOT ONE PER FIELD. `auth/layout.blade.php`'s own
 * `.errors` block loops `$errors->all()`, but every controller behind these
 * eight screens answers a failure with exactly one sentence (plan §3.6) — so
 * this draws one line, not a list, and a controller that ever needs two has
 * the wrong shape, not this component.
 *
 * ⚠️ `languages` AND `below` ARE NODES, NOT STRINGS — the same shape
 * `UsageView`'s `picker` and `Notice`'s `icon` already take
 * (`resources/js/ui/system/UsageView.tsx`). Real `<a href>` elements have no
 * Tier A equivalent (`@piju/ui`'s `Pressable` forwards no `href`,
 * react-native-web's own `forwardedProps` module never did — plan §3.6), so
 * the container builds them as a Tier B leaf and hands the finished tree
 * down. See `resources/js/web/guest/LanguageWays.tsx`.
 *
 * ⚠️ NO `useBreakpoint()`, AND NO WIDTH LOGIC AT ALL. Plan §3.5: the guest
 * tree paints one column at every width, because a value React branches on
 * has no `var()` equivalent and a snap from wide to narrow after the first
 * paint is a regression these pages do not have today.
 */

import React from 'react';
import { Image, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface AuthCardProps {
  /** A versioned URL — `versionedAsset('/assets/img/logo-square.svg')` today. */
  markSrc: string;
  brandName: string;
  lead: string;
  /** One sentence, built by the controller from a validator's error bag. `null`/absent when nothing failed. */
  error?: string | null;
  /** `session('status')`, verbatim. `null`/absent when there is none. */
  notice?: string | null;
  /** The screen's own form or content — `@yield('content')`. */
  children: React.ReactNode;
  /** A line under the content — `@hasSection('below')`. */
  below?: React.ReactNode;
  /** The language switch, as a finished node — `LanguageWays`. */
  languages?: React.ReactNode;
  testID?: string;
}

export function AuthCard(props: AuthCardProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    // ⚠️ THE CARD IS LIFTED OFF THE GROUND, WITH `shade-deep` RATHER THAN A
    // FIXED BLACK. It is `#0f172a` in the light theme and `#000000` in the
    // dark one, which is the difference between a shadow that sits on the
    // page's own blue-grey and one that greys it. The shape is `shadow-md`'s
    // far half, approximated: react-native-web maps `shadow*` to `box-shadow`
    // with no spread, so the token's two-layer string cannot be used here
    // (and `boxShadow` itself is refused by `@piju/ui`'s style guard,
    // `packages/ui/style.ts`).
    card: {
      width: '100%',
      maxWidth: 380,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 18,
      paddingBlock: 30,
      paddingInline: 32,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 16 },
      shadowOpacity: 0.1,
      shadowRadius: 34,
    },
    brand: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 11,
      marginBottom: 26,
    },
    mark: {
      width: 34,
      height: 34,
    },
    brandName: {
      fontFamily: tokens['font-display'],
      fontWeight: 700,
      fontSize: 21,
      lineHeight: 24,
      color: tokens.ink,
    },
    lead: {
      fontFamily: tokens['font-sans'],
      fontWeight: 600,
      fontSize: 16,
      lineHeight: 20,
      color: tokens.muted,
      marginBottom: 22,
    },
    error: {
      marginBottom: 18,
      paddingBlock: 11,
      paddingInline: 13,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.brick,
      borderRadius: 10,
      backgroundColor: tokens['brick-tint'],
    },
    errorText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19,
      color: tokens['brick-ink'],
    },
    notice: {
      marginBottom: 18,
      paddingBlock: 11,
      paddingInline: 13,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.forest,
      borderRadius: 10,
      backgroundColor: tokens['forest-tint'],
    },
    noticeText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19,
      color: tokens['forest-ink'],
    },
    below: {
      fontFamily: tokens['font-sans'],
      marginTop: 24,
      textAlign: 'center',
      fontSize: 12,
      lineHeight: 18,
      color: tokens.faint,
    },
    languages: {
      marginTop: 14,
    },
  });

  return (
    // ⚠️ `role="main"` AND `role="heading"` ARE THE `<main>` AND THE `<h1>` THE
    // DELETED LAYOUT WROTE BY HAND (`<main class="card">`, `<h1>@yield('lead')
    // </h1>`). react-native-web turns both into real elements rather than mere
    // announcements (`propsToAccessibilityComponent`), and without them these
    // eight pages have no landmark and no heading of any level at all: `H` and
    // landmark navigation reach nothing, and the page announces as an
    // unlabelled group of form controls. `role="alert"`/`role="status"` below
    // already rely on the same forwarding.
    <View style={styles.card} role="main" testID={props.testID}>
      <View style={styles.brand}>
        <Image source={{ uri: props.markSrc }} style={styles.mark} />
        <Text style={styles.brandName}>{props.brandName}</Text>
      </View>

      <Text style={styles.lead} role="heading" aria-level={1}>
        {props.lead}
      </Text>

      {props.error != null && (
        <View style={styles.error} role="alert" testID={props.testID === undefined ? undefined : `${props.testID}-error`}>
          <Text style={styles.errorText}>{props.error}</Text>
        </View>
      )}

      {props.notice != null && (
        <View style={styles.notice} role="status" testID={props.testID === undefined ? undefined : `${props.testID}-notice`}>
          <Text style={styles.noticeText}>{props.notice}</Text>
        </View>
      )}

      {props.children}

      {props.below !== undefined && <View style={styles.below}>{props.below}</View>}

      {props.languages !== undefined && <View style={styles.languages}>{props.languages}</View>}
    </View>
  );
}
