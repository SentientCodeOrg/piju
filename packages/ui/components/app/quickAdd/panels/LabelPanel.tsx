/**
 * Quick add's label panel — the Tier A twin of
 * `resources/views/app/partials/quick-add-pick.blade.php`'s `label` branch
 * (`:96-101`) and `web/quickAdd/box.ts`'s `drawLabelRows()` (`:2874`) and
 * `toggleLabel()` (`:2919`).
 *
 * ⚠️ TIER A: PROPS AND CALLBACKS, NOTHING ELSE. No DOM, no `window`, no
 * `document`, no transport. `quickAddView.ts`'s `LabelPanelProps` is the
 * contract; read it before this file.
 *
 * ⚠️ THE ONE PANEL THAT DOES NOT CLOSE ON A PRESS — several labels at once
 * is the point of this panel, so `onToggle` fires on every press and this
 * file has no notion of "close" to withhold: whether the panel stays open is
 * entirely the caller's business (`QuickAddBoxProps.onOpenPanel`), not
 * this component's.
 *
 * ⚠️ `chosen` IS THE WHOLE MARKED SET, NOT A DELTA. `box.ts`'s own
 * `drawLabelRows()` ticked a row from `parsed.labels.some(...)`; this reads
 * the identical fact off `props.chosen`, compared by `Number(id)` exactly as
 * the original did, because a label id can arrive as a string over the
 * wire.
 *
 * ⚠️ A PERSONAL BOARD OFFERS NO LABELS AT ALL — measured in a browser, not
 * read off the markup (see this round's own brief). `available: []` is a
 * legitimate destination.
 *
 * ⚠️ ROUND 4b-ii, FINDING 4: AND SO IS A FETCH STILL IN FLIGHT, WHICH IS A
 * DIFFERENT SENTENCE. An earlier draft of `LabelPanelProps` carried no
 * `known` flag, so this file could not tell "this space has no labels" from
 * "the vocabulary has not answered yet" and drew the empty sentence for
 * both — `box.ts:2896-2906`'s own `drawLabelRows()` hid "No labels yet"
 * until `state.vocabularies[destination]` was actually `!== undefined`, and
 * every slow load told the reader their space was empty. `known` is now the
 * contract's own prop; the empty text is gated on it below.
 *
 * ⚠️ NO `nameCollisions()` HERE. `box.ts`'s `drawLabelRows()` never called
 * it — labels are ticked, not disambiguated by id — so this file does not
 * invent a rule the original did not have.
 *
 * ⚠️ ROUND 4b-ii, FINDING 3: THE ROW KEEPS THE FOCUS, ACROSS A PRESS. `box.
 * ts`'s own `toggleLabel()` (`:2912`, `:2935`) wrote the token, rebuilt the
 * rows, then re-queried and re-focused the SAME row by id — "the panel stays
 * open and the row keeps the focus… several labels at once is the point,"
 * that function's own words. Toggling a label rewrites the sentence's own
 * text (a `#name` token, `writeToken()`), and `QuickAddHost.tsx`'s caret
 * `useLayoutEffect` — another agent's file — re-focuses the SENTENCE field
 * on every `state.value` change, which is exactly what a label toggle is.
 * That effect is an ANCESTOR of this component (`QuickAddHost` renders
 * `QuickAddBox` renders this), and React fires `useLayoutEffect`s child-
 * before-parent within one commit, so a same-phase attempt here to hold the
 * focus loses the race every time — the host's effect runs after and always
 * wins.
 *
 * The fix below wins on purpose, by using `useEffect` rather than
 * `useLayoutEffect`: passive effects across the WHOLE tree run strictly
 * after every layout effect in that commit has already run, regardless of
 * component depth, so a row re-focused from `useEffect` here is the LAST
 * word, not the host's. `rowRefs`/`FocusHandle` is `MineSectionMenu.tsx`'s
 * own precedent for a Tier A focus handle that never names the DOM type
 * (`TierAStaysPortableTest` again).
 *
 * ⚠️ `icon` IS THE CONTRACT'S OWN, AND IT IS REQUIRED — see `QuickAddIcon`'s
 * docblock in `quickAddView.ts`. An earlier draft of this file declared an
 * OPTIONAL icon of its own falling back to a Unicode tick, as two sibling
 * panels independently did; a component that quietly draws a stand-in in
 * production is exactly what that channel exists to prevent. `testID` alone
 * is still this file's own addition, and nothing on screen reads it.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import type { Label } from '../quickAddSpec';
import type { LabelPanelProps as LabelPanelSpecProps } from '../quickAddView';

export interface LabelPanelProps extends LabelPanelSpecProps {
  /** Not part of `quickAddView.ts`'s contract, and nothing on screen reads it. */
  testID?: string;
}

/** A focusable handle — never the DOM type itself, see `TierAStaysPortableTest`. */
type FocusHandle = { focus: () => void };

export function LabelPanel(props: LabelPanelProps): React.ReactElement {
  const tokens = useTokens();
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);

  // Finding 3's own machinery — see this file's own top docblock. `tick`
  // exists so pressing the SAME row twice in a row still re-runs the effect
  // below (two presses that both leave `lastToggled` at the same id would
  // otherwise be one state value to React, and the second press would not
  // refire it).
  const rowRefs = React.useRef<Record<string, FocusHandle | null>>({});
  const lastToggled = React.useRef<string | null>(null);
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => {
    if (lastToggled.current === null) return;

    rowRefs.current[lastToggled.current]?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  const id = (suffix: string): string | undefined =>
    props.testID === undefined ? undefined : `${props.testID}-${suffix}`;

  const styles = StyleSheet.create({
    rows: {
      flexDirection: 'column',
      gap: 1.6,
    },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8.8,
      width: '100%',
      paddingBlock: 7.2,
      paddingInline: 8.8,
      borderRadius: 9,
    },
    optionHovered: {
      backgroundColor: tokens['accent-tint'],
    },
    dot: {
      width: 9.6,
      height: 9.6,
      borderRadius: 999,
      flexGrow: 0,
      flexShrink: 0,
    },
    text: {
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      color: tokens['ink-soft'],
    },
    textHovered: {
      color: tokens.ink,
    },
    textOn: {
      color: tokens.ink,
      fontWeight: 600,
    },
    check: {
      marginLeft: 'auto',
      fontFamily: tokens['font-sans'],
      fontSize: 10.75,
      color: tokens.forest,
      opacity: 0,
    },
    checkOn: {
      opacity: 1,
    },
    empty: {
      margin: 0,
      paddingBlock: 4.8,
      paddingInline: 6.4,
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      color: tokens.muted,
    },
  });

  const isOn = (label: Label): boolean =>
    props.chosen.some((other) => Number(other.id) === Number(label.id));

  return (
    <View testID={props.testID}>
      <View style={styles.rows} testID={id('rows')}>
        {props.available.map((label) => {
          const on = isOn(label);
          const key = String(label.id);
          const hovered = hoveredId === key;

          return (
            <Pressable
              key={key}
              ref={(node) => {
                rowRefs.current[key] = node;
              }}
              role="button"
              aria-pressed={on}
              onPress={() => {
                lastToggled.current = key;
                setTick((current) => current + 1);
                props.onToggle(label);
              }}
              onHoverIn={() => setHoveredId(key)}
              onHoverOut={() => setHoveredId((current) => (current === key ? null : current))}
              style={[styles.option, hovered && styles.optionHovered]}
              testID={id(`row-${key}`)}
            >
              {label.color !== null && label.color !== undefined && label.color !== '' && (
                <View style={[styles.dot, { backgroundColor: label.color }]} testID={id(`row-${key}-dot`)} />
              )}

              <Text numberOfLines={1} style={[styles.text, hovered && styles.textHovered, on && styles.textOn]}>
                {label.name}
              </Text>

              <Text style={[styles.check, on && styles.checkOn]} aria-hidden>
                {props.icon('fas fa-check')}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {props.known && props.available.length === 0 && (
        <Text style={styles.empty} testID={id('empty')}>
          {props.labels.noLabels}
        </Text>
      )}
    </View>
  );
}
