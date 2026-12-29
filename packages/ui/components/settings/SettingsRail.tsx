/**
 * The dialog's left rail: a search box, then either the tab list (grouped
 * by section) or the hits a typed term found — the shape the vanilla
 * modal's `settings-modal.blade.php` (deleted by the flip) drew in its own
 * `<nav class="tasks-settings-rail">`, rebuilt on `@piju/ui` primitives.
 *
 * ⚠️ TIER A. `matches`/`search` themselves live in `@piju/core/settings/
 * search` (Node-safe, no React, shared with `piju-mobile`); this file only
 * draws whatever `hits` it is handed — `null` means "not searching", so the
 * tab list shows; an array, even empty, means the term found nothing and
 * `noHitsLabel` shows instead of the tab list. `SettingsDialog` is what
 * computes `hits`, not this component.
 *
 * ⚠️ SECTION HEADINGS ARE CONDITIONAL ON THE COUNT OF NON-EMPTY SECTIONS,
 * NOT ON `sections.length` — the vanilla modal's `settings-modal.blade.php`
 * (deleted by the flip) had its own `:195` `@if (count($settingsSections) >
 * 1)`, restated here as a filter over
 * `tabs` before the count is taken. A `sections` entry with no tab in it
 * (a section a host has gated away entirely) draws nothing and does not
 * count towards the threshold.
 *
 * ⚠️ THE SEARCH BOX IS UNCONTROLLED, LIKE EVERY OTHER `TextInput` IN THIS
 * PRODUCT (see `@piju/ui`'s own docblock) — there is no `value` prop to hand
 * it, on purpose, because a controlled `onChangeText` can drop a keystroke
 * under React's own scheduling. `SettingsDialog` clears its search draft
 * after a tab hit is chosen — `search.term` becomes `''` again — and an
 * uncontrolled field does not follow a prop back down on its own.
 *
 * ⚠️ THIS USED TO BE A `key` THAT FLIPPED BETWEEN EMPTY AND NON-EMPTY
 * `search.term`, WHICH REMOUNTED THE FIELD (AND DROPPED FOCUS) ON THE VERY
 * FIRST KEYSTROKE OF EVERY SEARCH — the empty→non-empty transition is
 * exactly the moment typing begins. Found 2026-09-06. The field now keeps
 * one identity for its whole life and the reset is applied the way a real
 * `TextInput.clear()` call would be on native: through the ref
 * react-native-web's own `TextInput` attaches `.clear()` to (see its
 * `imperativeRef`), fired from an effect that watches `search.term` and
 * clears the field whenever the host has gone back to `''`. A user
 * backspacing to empty already leaves the field showing `''` itself, so the
 * call lands as a no-op there and only does anything the moment
 * `SettingsDialog.handleHit` resets the draft out from under a chosen tab.
 *
 * ⚠️ `aria-current` HAS NO REACT NATIVE EQUIVALENT — RN's own accessibility
 * state is `checked`/`disabled`/`selected`/`busy`/`expanded`, nothing that
 * means "this is the page you are on", and widening `@piju/ui`'s `Pressable`
 * to carry a web-only ARIA attribute was out of this change's scope (see the
 * settings-dialog step 0 report). The current tab row is instead marked with
 * `accessibilityState={{selected}}` (`aria-selected`), the nearest portable
 * state, plus its own visual highlight.
 */

import React, { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from '@piju/ui';

import type { SearchEntry } from '@piju/core/settings/search';

import { fieldFocus } from '@piju/ui/focusRing';
import { useTokens } from '@piju/ui/tokens';

export interface SettingsRailSection {
  key: string;
  label: string;
}

export interface SettingsRailTab {
  key: string;
  section: string;
  label: string;
  icon?: React.ReactNode;
  /**
   * The pane head's title and dateline once this tab is current — the same
   * two values `settings-modal.js` used to read off `data-title`/
   * `data-dateline` on the rail link itself. Not drawn by this component;
   * kept on the tab so whoever fills the pane head has them without a
   * second lookup.
   */
  title: string;
  dateline: string | null;
}

export interface SettingsRailSearch {
  term: string;
  onChange: (term: string) => void;
  placeholder: string;
  label: string;
  /**
   * The magnifier drawn inside the box, supplied by a Tier B container the
   * same way `SettingsRailTab.icon` already is — this component never picks
   * an icon set itself. Left out, the box draws exactly as it did before the
   * glyph existed: the field alone, at the same height and padding.
   */
  icon?: React.ReactNode;
}

export interface SettingsRailProps {
  sections: SettingsRailSection[];
  tabs: SettingsRailTab[];
  current: string | null;
  onSelect: (tabKey: string) => void;
  search: SettingsRailSearch;
  /** `null` means "not searching"; an empty array means the term found nothing. */
  hits: SearchEntry[] | null;
  onHit: (entry: SearchEntry) => void;
  noHitsLabel: string;
  testID?: string;
}

/**
 * The handle react-native-web's own `TextInput` attaches `.clear()` to —
 * named STRUCTURALLY, by the one method this file calls on it, and never as
 * a DOM type.
 *
 * ⚠️ THIS SAID `HTMLElement & { clear?: () => void }` AND WAS THE ONLY DOM
 * TYPE IN THE WHOLE OF TIER A. `resources/js/ui/` is meant to compile and run
 * where there is no `lib.dom` at all (AGENTS.md: "Tier A (portable, no
 * DOM)"), and a type is as much a dependency as a call is —
 * `TierAStaysPortableTest` now refuses the name outright, which is why the
 * ref below is filled by a callback that hands the platform's own instance
 * across: react-native-web gives an element with `.clear()` bolted on, React
 * Native gives a `TextInput` instance that has `.clear()` of its own, and
 * this file wants nothing else from either.
 */
interface ClearableInput {
  clear?: () => void;
}

export function SettingsRail(props: SettingsRailProps): React.ReactElement {
  const tokens = useTokens();
  const searching = props.hits !== null;
  const searchRef = useRef<ClearableInput | null>(null);
  const [searchFocused, setSearchFocused] = React.useState(false);

  // See the docblock above: an external reset (a chosen search hit) is the
  // only time `search.term` goes back to `''` without the field already
  // showing `''` itself, so this only ever does real work at that moment.
  useEffect(() => {
    if (props.search.term === '') searchRef.current?.clear?.();
  }, [props.search.term]);

  const nonEmptySections = props.sections.filter((section) =>
    props.tabs.some((tab) => tab.section === section.key)
  );
  const showHeadings = nonEmptySections.length > 1;

  const ring = fieldFocus(tokens);

  const styles = StyleSheet.create({
    rail: {
      gap: 12,
      minWidth: 200,
    },
    // ⚠️ THE BOX IS THE `View`, NOT THE FIELD, BECAUSE THE GLYPH SITS INSIDE
    // IT. A magnifier drawn beside a bordered input would be a second box's
    // worth of chrome; drawn inside one, the border, the radius and the
    // focus ring all belong to the row and the field itself is borderless.
    // Blade reached the same shape from the other side, with an absolutely
    // positioned `.tasks-search-glass` over a padded input
    // (`app.css:4230`); a row is what react-native-web and React Native
    // both lay out without a measured offset.
    searchBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      height: 34,
      paddingInline: 12,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    searchBoxFocused: ring.on,
    // `lineHeight` pinned to `fontSize`: this `Text`'s whole content is an
    // icon glyph (`props.search.icon`), so the family change alone would
    // otherwise shift it inside the search box's fixed-height row.
    searchGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 12,
      color: tokens.faint,
    },
    searchField: {
      // ⚠️ `flexShrink`/`minWidth` TOGETHER, NOT `flex: 1` ALONE — a
      // react-native-web `View` is `flex-shrink: 0`, and a field that may
      // not shrink takes its max-content width and pushes the rail's own
      // 200px minimum out from the inside.
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      // The whole box is the target, not just the text: a press anywhere in
      // the row's height puts the caret in the field.
      alignSelf: 'stretch',
      borderWidth: 0,
      paddingBlock: 0,
      backgroundColor: 'transparent',
      color: tokens.ink,
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      ...ring.off,
    },
    tabs: {
      gap: 2,
    },
    heading: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      fontWeight: 700,
      letterSpacing: 0.6,
      textTransform: 'uppercase',
      color: tokens.faint,
      paddingBlockStart: 10,
      paddingBlockEnd: 4,
      paddingInline: 8,
    },
    tabRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingBlock: 8,
      paddingInline: 8,
      borderRadius: 8,
    },
    // `.tasks-settings-tabs a:hover` (deleted alongside the settings modal —
    // `git show 8cb4aebc^:resources/css/app.css`) was `background: var(--hover)`
    // and nothing else; `tabRowCurrent` is placed after it below so the
    // current tab's own tint still wins under the pointer, the same order
    // `.tasks-settings-tabs a.active` outranked `:hover` in that sheet.
    tabRowHovered: {
      backgroundColor: tokens.hover,
    },
    tabRowCurrent: {
      backgroundColor: tokens['accent-tint'],
    },
    tabLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    tabLabelCurrent: {
      fontWeight: 700,
      color: tokens['accent-deep'],
    },
    hits: {
      gap: 2,
    },
    hitRow: {
      gap: 2,
      paddingBlock: 8,
      paddingInline: 8,
      borderRadius: 8,
    },
    // `.tasks-settings-hit:hover { background: var(--hover) }`, same source.
    hitRowHovered: {
      backgroundColor: tokens.hover,
    },
    hitLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    hitWhere: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      color: tokens.muted,
    },
    noHits: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      color: tokens.muted,
      paddingInline: 8,
      paddingBlockStart: 4,
    },
  });

  return (
    <View style={styles.rail} testID={props.testID}>
      <View style={[styles.searchBox, searchFocused && styles.searchBoxFocused]}>
        {props.search.icon !== undefined && (
          <Text style={styles.searchGlyph} aria-hidden>
            {props.search.icon}
          </Text>
        )}

        <TextInput
          ref={(instance) => {
            // `@piju/ui`'s `TextInput` is typed to the web renderer's own
            // handle; `as unknown` is what keeps the DOM's name out of Tier A
            // while still reading the one method both platforms give.
            searchRef.current = instance as unknown as ClearableInput | null;
          }}
          defaultValue={props.search.term}
          placeholder={props.search.placeholder}
          // ⚠️ `--faint`, NOT THE BROWSER'S DEFAULT, which is derived from
          // `color` — `--ink` here — and draws the invitation as dark as a
          // typed-in value. Blade says `--faint` on every field it draws
          // (`app-drawer.css:3160` and its two neighbours).
          placeholderTextColor={tokens.faint}
          accessibilityLabel={props.search.label}
          onChangeText={props.search.onChange}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          onSubmitEditing={() => {
            if (props.hits !== null && props.hits.length > 0) props.onHit(props.hits[0] as SearchEntry);
          }}
          style={styles.searchField}
          testID={props.testID === undefined ? undefined : `${props.testID}-search`}
        />
      </View>

      {searching ? (
        props.hits !== null && props.hits.length > 0 ? (
          <View style={styles.hits} testID={props.testID === undefined ? undefined : `${props.testID}-hits`}>
            {props.hits.map((hit, index) => (
              <Pressable
                key={`${hit.kind}-${index}`}
                onPress={() => props.onHit(hit)}
                style={({ hovered }) => [styles.hitRow, hovered && styles.hitRowHovered]}
                testID={props.testID === undefined ? undefined : `${props.testID}-hit-${index}`}
              >
                <Text style={styles.hitLabel}>{hit.label}</Text>
                <Text style={styles.hitWhere}>{hit.where}</Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <Text style={styles.noHits} testID={props.testID === undefined ? undefined : `${props.testID}-no-hits`}>
            {props.noHitsLabel}
          </Text>
        )
      ) : (
        <View style={styles.tabs} testID={props.testID === undefined ? undefined : `${props.testID}-tabs`}>
          {nonEmptySections.map((section) => (
            <React.Fragment key={section.key}>
              {showHeadings && <Text style={styles.heading}>{section.label}</Text>}

              {props.tabs
                .filter((tab) => tab.section === section.key)
                .map((tab) => {
                  const current = tab.key === props.current;

                  return (
                    <Pressable
                      key={tab.key}
                      role="link"
                      accessibilityLabel={tab.label}
                      accessibilityState={{ selected: current }}
                      onPress={() => props.onSelect(tab.key)}
                      style={({ hovered }) => [styles.tabRow, hovered && styles.tabRowHovered, current && styles.tabRowCurrent]}
                      testID={props.testID === undefined ? undefined : `${props.testID}-tab-${tab.key}`}
                    >
                      {tab.icon}
                      <Text style={[styles.tabLabel, current && styles.tabLabelCurrent]}>{tab.label}</Text>
                    </Pressable>
                  );
                })}
            </React.Fragment>
          ))}
        </View>
      )}
    </View>
  );
}
