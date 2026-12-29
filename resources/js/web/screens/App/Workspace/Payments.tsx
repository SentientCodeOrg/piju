/**
 * `App/Workspace/Payments` — the container. `GET /workspace/payments`.
 *
 * `PaymentsView` (Tier A, `resources/js/ui/app/workspace/PaymentsView.tsx`)
 * draws the disclaimer, the plan/price/seats/total table and the waiver in
 * its read-only mode; this screen has **no write route at all**
 * (`WorkspacePaymentsController` — plan §1.4's own table), so this file is
 * Inertia, the app bar and two same-app navigations, nothing more.
 *
 * ⚠️ `onChangePlan`/`onGoToApply`, NOT HREFS. `PaymentsView`'s own docblock:
 * a same-app destination is a callback in Tier A, never an `<a>` this
 * component would have to intercept — both `changePlanHref` and
 * `waiver.goHref` (`WorkspacePaymentsController::show()`'s own props) are
 * turned into `router.visit(...)` calls here.
 */

import { router } from '@inertiajs/react';
import React from 'react';

import { PaymentsView, type PaymentsViewProps } from '@piju/ui/components/app/workspace/PaymentsView';
import { AppBarPage } from '../../../chrome/AppBarPage';
import { useChrome } from '../../../chrome/useChrome';
import { SectionShell } from '../../../app/workspace/SectionShell';
import { useFlash } from '../../../system/useFlash';
import type { WorkspaceScreenProps } from './types';

type Props = WorkspaceScreenProps<{
  workspaceName: string;
  planLabel: string;
  rows: PaymentsViewProps['rows'];
  noneNotice: string;
  billingFromLine: string;
  seatMeaning: string;
  changePlanHref: string;
  changePlanLabel: string;
  waiver: PaymentsViewProps['waiver'] & { goHref: string | null };
  text: PaymentsViewProps['text'];
}>;

export default function Payments(props: Props): React.ReactElement {
  const { title, url, flash, workspaceName, planLabel, rows, noneNotice, billingFromLine, seatMeaning, changePlanHref, changePlanLabel, waiver, text } = props;

  useChrome(url, title, 'workspace-payments');
  useFlash(flash);

  const onChangePlan = (): void => router.visit(changePlanHref);
  const onGoToApply = waiver.goHref !== null ? (): void => router.visit(waiver.goHref as string) : undefined;

  return (
    <>
      <AppBarPage
        title={title}
        chips={
          <>
            <span>{workspaceName}</span>
            <span className="dot" />
            <span>{planLabel}</span>
          </>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <div className="tasks-pane tasks-pane--stack">
          <SectionShell>
            <PaymentsView
              rows={rows}
              noneNotice={noneNotice}
              billingFromLine={billingFromLine}
              seatMeaning={seatMeaning}
              changePlanLabel={changePlanLabel}
              onChangePlan={onChangePlan}
              waiver={{ ...waiver, onGoToApply }}
              planIcon={<i className="fas fa-gem" aria-hidden="true" />}
              noticeIcon={<i className="fas fa-circle-info" aria-hidden="true" />}
              waiverIcon={<i className="fas fa-hand-holding-heart" aria-hidden="true" />}
              text={text}
            />
          </SectionShell>
        </div>
      </div>
    </>
  );
}
