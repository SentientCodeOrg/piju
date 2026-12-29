/**
 * Workspace › Payments — `payments.blade.php`: the disclaimer that nothing
 * is charged, the plan/price/seats/total table, and the not-for-profit
 * waiver in its read-only mode.
 *
 * ⚠️ TIER A. Draws with `@piju/ui`, `useTokens()`, this directory's own
 * `SettingsHeading`/`SettingsHint`/`WaiverPanel` and `ui/system/{Notice,
 * TextLink}` only — see `docs/handbook/frontend/react.md`.
 *
 * ⚠️ THIS SCREEN HAS NO WRITE ROUTE AT ALL (plan §1.4's own table: "Writes
 * 0"). Every callback below either navigates within the app
 * (`onChangePlan`, `onGoToApply`) or does nothing this file has to know
 * about — there is no `onSubmit`, no form state, no `errors` prop, because
 * there is nothing here that posts.
 *
 * ⚠️ `onChangePlan`/`onGoToApply`, NOT `changePlanHref`/`goHref`. §1.4 names
 * the controller's own prop `changePlanHref: string`, but a same-app
 * destination is a callback in Tier A, never an href this component would
 * have to intercept itself — `WaiverPanel`'s own docblock already made this
 * exact call for its "go apply" link (`onGoToApply`, not `goHref`), and
 * `Pressable.href`'s own docblock in `packages/ui/primitives.tsx` explains
 * why: a Tier A `href` cannot also run an Inertia visit without navigating
 * twice. This view follows the same rule for "Change plan" — the container
 * turns each into a `router.visit(...)`; this view never renders an `<a>`.
 *
 * ⚠️ `WaiverPanel` IS HANDED `mayApply={false}` UNCONDITIONALLY, matching
 * plan §1.4: "The same object General sends, with `mayApply` forced false
 * and a `goHref` set." Every field the form branch would need (organisation,
 * proof picker, …) is still a REQUIRED prop on `WaiverPanelProps`, so this
 * file wires them to inert placeholders — they are never rendered because
 * `mayApply` is always false here, not because the values matter.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Notice } from '@piju/ui/components/system/Notice';
import { TextLink } from '../../system/TextLink';
import { SettingsHeading } from './SettingsHeading';
import { SettingsHint } from './SettingsHint';
import { WaiverPanel, type WaiverStatus } from './WaiverPanel';

function noop(): void {}

export interface PaymentsRows {
  planRowLabel: string;
  planRowValue: string;
  priceRowLabel: string;
  /** `app.plan_price_free` or `app.workspace_payments_price` — finished. */
  priceRowValue: string;
  seatsRowLabel: string;
  /** The seat count, already a string. */
  seatsRowValue: string;
  totalRowLabel: string;
  /** `app.workspace_payments_total` or `_total_free` — finished. */
  totalRowValue: string;
}

/** The same shape `WorkspaceGeneralProps['waiver']` carries, minus the form
 *  fields this screen never shows (`mayApply` is always `false` here), plus
 *  the read-only mode's own "go apply" link. */
export interface PaymentsWaiver {
  status: WaiverStatus | null;
  stateLine: string | null;
  renewLine: string | null;
  note: string | null;
  hint: string;
  /** Both set only when `canEdit` — the container leaves them `undefined`
   *  otherwise, exactly as `waiver.blade.php:112`'s own `@elseif (!$form &&
   *  $canEdit)` gates the link. */
  goLabel?: string;
  onGoToApply?: () => void;
}

export interface PaymentsViewProps {
  rows: PaymentsRows;
  /** `app.workspace_payments_none` — the disclaimer that nothing is charged. */
  noneNotice: string;
  /** `app.workspace_payments_billing_from`, `['month', 'notice']` — finished. */
  billingFromLine: string;
  /** `app.workspace_seat_meaning`. */
  seatMeaning: string;
  changePlanLabel: string;
  onChangePlan: () => void;

  waiver: PaymentsWaiver;

  /** Font Awesome nodes from the web container. Native passes nothing. */
  planIcon?: React.ReactNode;
  noticeIcon?: React.ReactNode;
  waiverIcon?: React.ReactNode;

  text: {
    /** No Blade body heading uses this key (`payments.blade.php` draws no
     *  `<h2>` for it — only the app-bar title does, which this Tier A view
     *  does not touch). Kept for exact parity with §1.4's `text` shape;
     *  see this batch's report for the ambiguity note. */
    payments: string;
    plan: string;
    waiverHeading: string;
  };

  testID?: string;
}

export function PaymentsView(props: PaymentsViewProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    page: {
      gap: 8,
    },
    noticeLines: {
      gap: 4,
    },
    noticeText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens['ink-soft'],
    },
    table: {
      gap: 0,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12.8,
      paddingVertical: 9.6,
      borderBottomWidth: 1,
      borderBottomStyle: 'solid',
      borderBottomColor: tokens.line,
    },
    rowLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens.ink,
    },
    rowValue: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      fontWeight: 700,
      color: tokens.ink,
    },
  });

  return (
    <View style={styles.page} testID={props.testID ?? 'workspace-payments'}>
      <Notice tone="info" icon={props.noticeIcon} testID="workspace-payments-none">
        <View style={styles.noticeLines}>
          <Text style={styles.noticeText}>{props.noneNotice}</Text>
          <Text style={styles.noticeText}>{props.billingFromLine}</Text>
        </View>
      </Notice>

      <SettingsHeading label={props.text.plan} icon={props.planIcon} anchor="workspace-payments-plan" testID="workspace-payments-plan-heading" />

      <View style={styles.table} testID="workspace-payments-table">
        <View style={styles.row}>
          <Text style={styles.rowLabel}>{props.rows.planRowLabel}</Text>
          <Text style={styles.rowValue}>{props.rows.planRowValue}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>{props.rows.priceRowLabel}</Text>
          <Text style={styles.rowValue}>{props.rows.priceRowValue}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>{props.rows.seatsRowLabel}</Text>
          <Text style={styles.rowValue}>{props.rows.seatsRowValue}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>{props.rows.totalRowLabel}</Text>
          <Text style={styles.rowValue}>{props.rows.totalRowValue}</Text>
        </View>
      </View>

      <SettingsHint>{props.seatMeaning}</SettingsHint>

      <SettingsHint>
        <TextLink label={props.changePlanLabel} onPress={props.onChangePlan} testID="workspace-payments-change-plan" />
      </SettingsHint>

      <WaiverPanel
        heading={props.text.waiverHeading}
        icon={props.waiverIcon}
        status={props.waiver.status}
        stateLine={props.waiver.stateLine}
        renewLine={props.waiver.renewLine}
        note={props.waiver.note}
        hint={props.waiver.hint}
        mayApply={false}
        applyLabel=""
        personalNote={null}
        goLabel={props.waiver.goLabel}
        onGoToApply={props.waiver.onGoToApply}
        organisation=""
        onOrganisationChange={noop}
        country=""
        onCountryChange={noop}
        registry=""
        onRegistryChange={noop}
        registrationNumber=""
        onRegistrationNumberChange={noop}
        formNote=""
        onFormNoteChange={noop}
        proofPicker={null}
        onSubmit={noop}
        organisationLabel=""
        countryLabel=""
        registryLabel=""
        registryPlaceholder=""
        numberLabel=""
        proofLabel=""
        proofHint=""
        noteLabel=""
        testID="workspace-payments-waiver"
      />
    </View>
  );
}
