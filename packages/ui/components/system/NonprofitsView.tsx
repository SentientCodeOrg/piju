/**
 * System › Non-profits: the waiver queue's body — the table, the grant
 * button, and the inline refuse panel.
 *
 * ⚠️ TIER A. See dev-docs/2026-09-05-pijuapp-react-frontend.md §18 and
 * `TrashView.tsx` for the container/view split this follows: the container,
 * `resources/js/web/screens/System/Nonprofits.tsx`, owns Inertia, the app bar
 * and the file-download navigation; this file owns nothing but the props and
 * callbacks it is handed.
 *
 * ⚠️ EVERY STRING ARRIVES TRANSLATED. `SystemNonprofitsController::show()`
 * builds `rows` and `labels` with `__()`/`trans_choice()` and
 * `App\Support\Formatter`; there is no translator import here and there must
 * never be one.
 *
 * ⚠️ `status` IS THE RAW `App\Support\Tenancy\Waivers::*` CONSTANT, sent
 * across so this file can branch on it exactly as the Blade page did — the
 * two string literals below (`PENDING`, `GRANTED`) are that constant's own
 * values, not new vocabulary invented here.
 *
 * ⚠️ THE REFUSE PANEL IS NOT `ConfirmPanel`. That component's typed field is a
 * single-line `Field` with no way to ask for `multiline` or `maxLength` — and
 * the Blade page's refusal note is both (a `<textarea>`, `maxlength="2000"`).
 * Rather than extend a component every `/system` screen shares for the sake
 * of one row of this one, this file draws its own inline panel from `Field`
 * and `Button` directly. It is one row's worth of state, so only one panel is
 * ever open at a time — a deliberate simplification from Blade's per-row
 * `<details>`, where more than one could be open together; nothing in the
 * product asks for two refusals typed at once.
 *
 * ⚠️ THE DRAFT NOTE RESETS WHEN A PANEL OPENS, NOT WHEN IT CLOSES — the same
 * rule `ConfirmPanel`'s own docblock states, for the same reason: opening a
 * second row's panel with the first row's half-typed refusal still sitting in
 * the ref would let "why" meant for one workspace go out under a different
 * one.
 *
 * ⚠️ THE EMPTY STATE IS `SystemTable`'s OWN, NOT BLADE'S. `nonprofits.blade.php`
 * hid the table — headers and all — behind an `@if ($rows === [])`, showing a
 * bare paragraph instead. `SystemTable` always draws its header row and puts
 * one spanning message row underneath when there is nothing to list, which is
 * how every other `/system` list in this migration draws its own empty state;
 * this file uses that rather than growing a second way to say "nothing here."
 */

import React, { useRef, useState } from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { Chip } from './Chip';
import { Field } from '@piju/ui/components/system/Field';
import { Detail, Hint } from './Hint';
import { SystemTable, type SystemColumn, type SystemRow } from './SystemTable';
import { TextLink } from './TextLink';

/** Mirrors `App\Support\Tenancy\Waivers::PENDING` — the only two states drawn as a chip. */
const PENDING = 'pending';
/** Mirrors `App\Support\Tenancy\Waivers::GRANTED`. */
const GRANTED = 'granted';

export interface NonprofitsRow {
  tenantId: number;
  workspace: string;
  plan: string;
  organisation: string;
  country: string;
  note: string | null;
  registry: string;
  number: string;
  hasProof: boolean;
  proofUrl: string;
  proofName: string;
  applicant: string;
  applicantEmail: string | null;
  appliedAt: string;
  status: string | null;
  statusLabel: string;
  until: string | null;
  decisionNote: string | null;
  canGrant: boolean;
  canRefuse: boolean;
}

export interface NonprofitsLabels {
  colWorkspace: string;
  colOrganisation: string;
  colRegistry: string;
  colApplicant: string;
  colState: string;
  grant: string;
  refuse: string;
  refuseNote: string;
  cancel: string;
  proofGone: string;
  none: string;
}

export interface NonprofitsViewProps {
  rows: NonprofitsRow[];
  hint: string;
  labels: NonprofitsLabels;
  onGrant: (tenantId: number) => void;
  onRefuse: (tenantId: number, note: string) => void;
  onOpenProof: (proofUrl: string) => void;
}

export function NonprofitsView(props: NonprofitsViewProps): React.ReactElement {
  const tokens = useTokens();
  const [refusingId, setRefusingId] = useState<number | null>(null);
  const draft = useRef('');

  const styles = StyleSheet.create({
    root: {
      gap: 14,
    },
    cell: {
      gap: 2,
    },
    // ⚠️ A COLOUR, ALWAYS — a bare <Text> is black under react-native-web,
    // and black on the dark ground is a cell that looks empty.
    plain: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    actions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
    },
    panel: {
      gap: 8,
      marginBlockStart: 6,
      padding: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
      minWidth: 220,
    },
    panelActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 8,
    },
  });

  const columns: SystemColumn[] = [
    { label: props.labels.colWorkspace, flex: 1.4, minWidth: 150 },
    { label: props.labels.colOrganisation, flex: 1.6, minWidth: 160 },
    { label: props.labels.colRegistry, flex: 1, minWidth: 120 },
    { label: props.labels.colApplicant, flex: 1.4, minWidth: 160 },
    { label: props.labels.colState, flex: 1, minWidth: 110 },
    { label: '', align: 'right', width: 150 },
  ];

  /** Open a fresh panel — resetting the draft, not just swapping which row it is for. See the file's own docblock. */
  const openRefuse = (tenantId: number): void => {
    draft.current = '';
    setRefusingId(tenantId);
  };

  /** The Blade field was `required`: an empty note is not a refusal, it is a no-op. */
  const submitRefuse = (tenantId: number): void => {
    const note = draft.current.trim();

    if (note === '') return;

    props.onRefuse(tenantId, note);
    setRefusingId(null);
  };

  const rows: SystemRow[] = props.rows.map((row) => {
    const isRefusing = refusingId === row.tenantId;

    return {
      key: row.tenantId,
      testID: `system-nonprofit-${row.tenantId}`,
      cells: [
        <View key="workspace" style={styles.cell}>
          <Text style={styles.plain}>{row.workspace}</Text>
          <Detail>{row.plan}</Detail>
        </View>,

        <View key="organisation" style={styles.cell}>
          <Text style={styles.plain}>{row.organisation}</Text>
          <Detail>{row.country}</Detail>
          {row.note !== null && <Detail>{row.note}</Detail>}
        </View>,

        <View key="registry" style={styles.cell}>
          <Text style={styles.plain}>{row.registry}</Text>
          <Detail>{row.number}</Detail>
          {row.hasProof ? (
            <TextLink label={row.proofName} onPress={() => props.onOpenProof(row.proofUrl)} />
          ) : (
            <Detail>{props.labels.proofGone}</Detail>
          )}
        </View>,

        <View key="applicant" style={styles.cell}>
          <Text style={styles.plain}>{row.applicant}</Text>
          {row.applicantEmail !== null && <Detail>{row.applicantEmail}</Detail>}
          <Detail>{row.appliedAt}</Detail>
        </View>,

        <View key="state" style={styles.cell}>
          {row.status === PENDING || row.status === GRANTED ? (
            <Chip label={row.statusLabel} />
          ) : (
            <Detail>{row.statusLabel}</Detail>
          )}
          {row.until !== null && <Detail>{row.until}</Detail>}
          {row.decisionNote !== null && <Detail>{row.decisionNote}</Detail>}
        </View>,

        <View key="actions" style={styles.actions}>
          {row.canGrant && (
            <Button
              label={props.labels.grant}
              tone="primary"
              onPress={() => props.onGrant(row.tenantId)}
              testID={`system-nonprofit-grant-${row.tenantId}`}
            />
          )}

          {row.canRefuse && !isRefusing && (
            <Button
              label={props.labels.refuse}
              tone="ghost"
              onPress={() => openRefuse(row.tenantId)}
              testID={`system-nonprofit-refuse-toggle-${row.tenantId}`}
            />
          )}

          {isRefusing && (
            <View style={styles.panel} testID={`system-nonprofit-refuse-panel-${row.tenantId}`}>
              <Field
                label={props.labels.refuseNote}
                multiline
                maxLength={2000}
                onChangeText={(next) => {
                  draft.current = next;
                }}
              />

              <View style={styles.panelActions}>
                <Button label={props.labels.cancel} tone="ghost" onPress={() => setRefusingId(null)} />
                <Button label={props.labels.refuse} tone="danger" onPress={() => submitRefuse(row.tenantId)} />
              </View>
            </View>
          )}
        </View>,
      ],
    };
  });

  return (
    <View style={styles.root}>
      <Hint>{props.hint}</Hint>

      <SystemTable columns={columns} rows={rows} emptyMessage={props.labels.none} />
    </View>
  );
}
