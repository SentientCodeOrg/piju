/**
 * Quick add's section panel — the Tier A twin of
 * `resources/views/app/partials/quick-add-pick.blade.php`'s `section` branch
 * (`:102-113`) and `web/quickAdd/box.ts`'s `drawSectionRows()` (`:2961`),
 * `doneHint()` (`:2950`) and `pickSection()` (`:3013`).
 *
 * ⚠️ TIER A: PROPS AND CALLBACKS, NOTHING ELSE. No DOM, no `window`, no
 * `document`, no transport. `quickAddView.ts`'s `SectionPanelProps` is the
 * contract; read it before this file.
 *
 * ⚠️ A ROW IS PRESSED, NEVER TOGGLED, HERE. `box.ts`'s own `pickSection()`
 * decided whether a second press on the chosen row CLEARS it — that
 * decision needed `state.last`'s own mark, which this panel does not carry —
 * so `onPick(section)` fires unconditionally on every press and the
 * toggle-off is the caller's to make, the same split `BoardPanelProps.onPick`
 * already draws for the destination pick.
 *
 * ⚠️ THE EMPTY TEXT IS A WHOLE SENTENCE, NOT A PHRASE — `app.no_sections`,
 * as opposed to the label panel's shorter `app.no_labels`. The two must not
 * be swapped (one of this round's own mutation checks).
 *
 * ⚠️ A PERSONAL BOARD OFFERS NO SECTIONS AT ALL — measured in a browser (see
 * this round's own brief). `sections: []` is a legitimate destination.
 *
 * ⚠️ ROUND 4b-ii, FINDING 4: AND SO IS A FETCH STILL IN FLIGHT, WHICH IS A
 * DIFFERENT SENTENCE. An earlier draft of `SectionPanelProps` carried no
 * `known` flag, so this file could not tell "this space has no sections"
 * from "the vocabulary has not answered yet" and drew the empty sentence for
 * both — `box.ts:2989-2996`'s own gate hid "No sections yet" until the
 * space's vocabulary had actually landed, and every slow load told the
 * reader their space was empty. `known` is now the contract's own prop; the
 * empty text is gated on it below.
 *
 * ⚠️ `nameCollisions()` DID NOT COME ACROSS to `quickAddCalc.ts` — see
 * `BoardPanel.tsx`'s own docblock for the full story. Ported here again,
 * verbatim, for the section list: `box.ts:2970-2979`'s own comment said why
 * one copy of the helper served both call sites and this split cannot share
 * it — a `Section` carries no `workspace`, so the collision key here is the
 * name alone, and the `#id` uses the section's own id (a `Section` has no
 * `spaceId` to prefer).
 *
 * ⚠️ A DONE SECTION SAYS SO ON ITS ROW, and that hint survives a collision
 * rather than being replaced by it — `nameCollisions()` APPENDS, it does not
 * overwrite (`box.ts:3811-3815`).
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
import type { Section } from '../quickAddSpec';
import type { SectionPanelProps as SectionPanelSpecProps } from '../quickAddView';

export interface SectionPanelProps extends SectionPanelSpecProps {
  /** Not part of `quickAddView.ts`'s contract, and nothing on screen reads it. */
  testID?: string;
}

interface Row {
  section: Section;
  hint: string | null;
}

/**
 * `box.ts`'s own `nameCollisions()` (`:3820-3842`), ported for a section row:
 * no `workspace` to key on, so the collision is on the name alone, and the
 * disambiguating number is always the section's own id. Mutates in place.
 */
function markCollisions(rows: Row[]): void {
  const seen: Record<string, number> = {};

  rows.forEach((row) => {
    seen[row.section.name] = (seen[row.section.name] || 0) + 1;
  });

  rows.forEach((row) => {
    if (seen[row.section.name] > 1) {
      row.hint = row.hint ? row.hint + ' · #' + row.section.id : '#' + row.section.id;
    }
  });
}

export function SectionPanel(props: SectionPanelProps): React.ReactElement {
  const tokens = useTokens();
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);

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
    hint: {
      marginLeft: 'auto',
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 600,
      color: tokens.faint,
    },
    check: {
      marginLeft: 8,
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

  const rows: Row[] = props.sections.map((section) => ({
    section,
    hint: section.is_done ? props.labels.sectionDone : null,
  }));

  markCollisions(rows);

  return (
    <View testID={props.testID}>
      <View style={styles.rows} testID={id('rows')}>
        {rows.map(({ section, hint }) => {
          const on = props.chosen !== null && Number(props.chosen.id) === Number(section.id);
          const key = String(section.id);
          const hovered = hoveredId === key;

          return (
            <Pressable
              key={key}
              role="button"
              aria-pressed={on}
              onPress={() => props.onPick(section)}
              onHoverIn={() => setHoveredId(key)}
              onHoverOut={() => setHoveredId((current) => (current === key ? null : current))}
              style={[styles.option, hovered && styles.optionHovered]}
              testID={id(`row-${key}`)}
            >
              <Text numberOfLines={1} style={[styles.text, hovered && styles.textHovered, on && styles.textOn]}>
                {section.name}
              </Text>

              {hint !== null && (
                <Text style={styles.hint} testID={id(`row-${key}-hint`)}>
                  {hint}
                </Text>
              )}

              <Text style={[styles.check, on && styles.checkOn]} aria-hidden>
                {props.icon('fas fa-check')}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {props.known && props.sections.length === 0 && (
        <Text style={styles.empty} testID={id('empty')}>
          {props.labels.noSections}
        </Text>
      )}
    </View>
  );
}
