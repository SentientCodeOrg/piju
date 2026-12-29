/**
 * System › Overview: the landing screen — is the product healthy, and what,
 * if anything, needs a superadmin to look at it right now.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` and the `/system` vocabulary
 * (`resources/js/ui/system/`, `Heading`/`Hint`/`Notice`/`StatCard`/
 * `StatGrid`/`TextLink`) only — no class names, no DOM, no translator, no
 * formatted number or date built here. `resources/js/web/screens/System/
 * Overview.tsx` is the container: it owns Inertia, the `overview` prop this
 * component is handed already finished, and the two heading icons this
 * component cannot draw itself (`<i>` is DOM). See `JobsView.tsx` for the
 * container/view split this follows, and its own `queueIcon` for the same
 * shape of prop.
 *
 * ⚠️ ALL FIVE CARDS, ALWAYS, IN THE ORDER GIVEN — never filtered, never
 * reordered. It is tempting to drop a card that is simply fine and let the
 * "Health" section shrink to whatever needs a look, but a page that hides a
 * row when it is fine cannot be trusted when it looks empty: a reader who
 * sees four cards has no way to know whether the fifth is missing because it
 * is healthy or because something failed to load it. The controller already
 * decided what each card says; this component's only job is to draw the
 * array it was handed, unchanged.
 *
 * ⚠️ AN ALERT ROW IS `Notice`, NOT A TABLE. "Needs you" is a short, often
 * single-digit list of things to look at, not the paged, columned data
 * `SystemTable` is for. It used to draw as a bare `TextLink` — a wall of
 * identically-blue underlined sentences with no way to tell a fault (SSR is
 * down) from routine waiting work (a waiver needs a decision) — so each row
 * is now a `Notice` carrying the alert's own `tone`, with the pressable
 * sentence as a `TextLink` INSIDE it: the tint tells you what kind of thing
 * this is before you have read a word, and the row is still exactly as
 * pressable as before. `tone` is never guessed here — see the note by
 * `OverviewAlert` below.
 *
 * ⚠️ EMPTY ALERTS DRAWS `allClear`, NOT AN EMPTY SECTION. A "Needs you"
 * heading with nothing under it reads as broken, not as good news — the
 * controller sends `allClear` for exactly this case, and this component
 * trusts `alerts.length === 0` as the only signal for when to show it,
 * the same way `UserView.tsx` trusts an empty array for its own "none of
 * these" sentences rather than re-deriving the state from something else.
 */

import React from 'react';
import { StyleSheet, View } from '@piju/ui';

import { Heading, Hint } from './Hint';
import { Notice } from '@piju/ui/components/system/Notice';
import { StatCard, StatGrid } from './StatCard';
import { TextLink } from './TextLink';

export interface OverviewCard {
  label: string;
  value: string;
}

export interface OverviewAlert {
  text: string;
  href: string;
  /**
   * ⚠️ SET BY THE CONTROLLER, NEVER DERIVED HERE. This screen does not
   * classify anything itself — that is this section's rule everywhere a
   * Tier A component takes a finished prop (see `SystemOverviewController`'s
   * own docblock on the alerts it builds). `warning` is something broken or
   * stopped; `info` is something waiting on a person while the product
   * behaves exactly as designed. This component only ever reads the value
   * it was handed and hands it straight to `Notice`.
   */
  tone: 'warning' | 'info';
}

export interface OverviewViewProps {
  hint: string;
  healthLabel: string;
  attentionLabel: string;
  allClear: string;
  cards: OverviewCard[];
  alerts: OverviewAlert[];
  onOpen: (href: string) => void;

  /** The container passes `<i>` nodes; native passes nothing — see `Notice`'s own `icon` prop. */
  healthIcon: React.ReactNode;
  attentionIcon: React.ReactNode;
}

export function OverviewView(props: OverviewViewProps): React.ReactElement {
  const styles = StyleSheet.create({
    root: {
      gap: 16,
    },
    section: {
      gap: 12,
    },
    alerts: {
      // ⚠️ NOT `gap: 4`. That value is what made the alerts read as one
      // dense block, line to line, with no way to tell where one ends and
      // the next begins — see the file's own docblock. `Notice`'s own
      // padding (10/12) plus this gap is what gives each alert room to read
      // as its own row rather than a wrapped paragraph.
      gap: 8,
    },
  });

  return (
    <View style={styles.root}>
      <View style={styles.section}>
        <Heading label={props.healthLabel} icon={props.healthIcon} />
        <Hint>{props.hint}</Hint>

        <StatGrid>
          {props.cards.map((card, index) => (
            <StatCard key={index} label={card.label} value={card.value} testID={`system-overview-card-${index}`} />
          ))}
        </StatGrid>
      </View>

      <View style={styles.section}>
        <Heading label={props.attentionLabel} icon={props.attentionIcon} />

        {props.alerts.length === 0 ? (
          <Hint>{props.allClear}</Hint>
        ) : (
          <View style={styles.alerts} testID="system-overview-alerts">
            {props.alerts.map((alert, index) => (
              <Notice key={index} tone={alert.tone} testID={`system-overview-alert-${index}`}>
                <TextLink label={alert.text} onPress={() => props.onOpen(alert.href)} />
              </Notice>
            ))}
          </View>
        )}
      </View>
    </View>
  );
}
