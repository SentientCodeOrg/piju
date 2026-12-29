/**
 * System › Audit: what a superadmin did, and to whom — the table, the
 * newest/older walk, and nothing that writes.
 *
 * ⚠️ TIER A. See dev-docs/2026-09-05-pijuapp-react-frontend.md §18 and
 * `TrashView.tsx` for the container/view split: the container,
 * `resources/js/web/screens/System/Audit.tsx`, owns Inertia, the app bar and
 * the act filter's `<select>` (a real DOM element, which is why it lives
 * there and not here); this file owns nothing but the props and callbacks it
 * is handed.
 *
 * ⚠️ NO VERBS, AND THE ABSENCE IS THE DESIGN — see `audit.blade.php`'s own
 * docblock. This view offers exactly two callbacks, `onNewest`/`onOlder`
 * (walking the same list) and `onOpen` (leaving it, to look at a subject) —
 * nothing here changes a row.
 *
 * ⚠️ EVERY STRING ARRIVES TRANSLATED, `SystemAuditController::show()` builds
 * `entries` and `labels` with `__()`/`trans_choice()` and
 * `App\Support\Formatter`; there is no translator import here. The one
 * deliberate exception, carried over unchanged from the Blade page, is
 * `AuditDetail.key` — the product's own words for its own acts
 * (`workspace_id`, `bytes`, `command`), never translated so they stay
 * grep-able against the code that wrote them.
 *
 * ⚠️ A SUBJECT LINK CALLS `onOpen(href)` RATHER THAN RENDERING ITS OWN
 * `<a>` — Tier A draws no HTML elements at all (`TierAStaysPortableTest`
 * refuses them), and a subject's page may still be Blade while the four
 * batches of this migration are landing in parallel. The container turns
 * `onOpen` into a full page load, never an Inertia visit — see its own
 * docblock.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Chip } from './Chip';
import { Detail, Hint } from './Hint';
import { SystemTable, type SystemColumn, type SystemRow } from './SystemTable';
import { TextLink } from './TextLink';

export interface AuditSubject {
  label: string | null;
  href: string | null;
  id: string | null;
  typeLabel: string;
}

export interface AuditDetail {
  key: string;
  value: string;
}

export interface AuditEntry {
  id: number;
  at: string;
  actor: string | null;
  actionLabel: string;
  subject: AuditSubject;
  details: AuditDetail[];
}

export interface AuditLabels {
  intro: string;
  filter: string;
  filterAll: string;
  colWhen: string;
  colWho: string;
  colAct: string;
  colSubject: string;
  colDetails: string;
  console: string;
  newest: string;
  older: string;
  none: string;
}

export interface AuditViewProps {
  entries: AuditEntry[];
  /** Whether there is a newer page to walk back to — the link's own URL lives in the container. */
  topUrl: string | null;
  /** Whether there is an older page — same reasoning as `topUrl`. */
  olderUrl: string | null;
  labels: AuditLabels;
  onOpen: (href: string) => void;
  onNewest: () => void;
  onOlder: () => void;
}

export function AuditView(props: AuditViewProps): React.ReactElement {
  const tokens = useTokens();
  const styles = StyleSheet.create({
    root: {
      gap: 12,
    },
    cell: {
      gap: 2,
    },
    // ⚠️ A COLOUR, ALWAYS. react-native-web's Text has no inherited colour of
    // its own, so a bare <Text> is black — invisible on the dark ground.
    plain: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    details: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
  });

  const columns: SystemColumn[] = [
    { label: props.labels.colWhen, width: 185, nowrap: true },
    { label: props.labels.colWho, width: 180 },
    { label: props.labels.colAct, flex: 1, minWidth: 120 },
    { label: props.labels.colSubject, flex: 1.4, minWidth: 140 },
    { label: props.labels.colDetails, flex: 2, minWidth: 180 },
  ];

  const rows: SystemRow[] = props.entries.map((entry) => ({
    key: entry.id,
    cells: [
      entry.at,

      entry.actor === null ? <Chip key="who" label={props.labels.console} /> : entry.actor,

      entry.actionLabel,

      <View key="subject" style={styles.cell}>
        {entry.subject.label !== null &&
          (entry.subject.href !== null ? (
            <TextLink label={entry.subject.label} onPress={() => props.onOpen(entry.subject.href as string)} />
          ) : (
            <Text style={styles.plain}>{entry.subject.label}</Text>
          ))}
        {entry.subject.id !== null && <Detail>{entry.subject.id}</Detail>}
        <Chip label={entry.subject.typeLabel} />
      </View>,

      <View key="details" style={styles.details}>
        {entry.details.map((detail, index) => (
          <Chip key={index} label={`${detail.key}: ${detail.value}`} />
        ))}
      </View>,
    ],
  }));

  return (
    <View style={styles.root}>
      <Hint>{props.labels.intro}</Hint>

      {props.topUrl !== null && <TextLink label={props.labels.newest} onPress={props.onNewest} />}

      <SystemTable columns={columns} rows={rows} emptyMessage={props.labels.none} />

      {props.olderUrl !== null && <TextLink label={props.labels.older} onPress={props.onOlder} />}
    </View>
  );
}
