/**
 * `App/Workspace/Reminders` — the container. `GET /workspace/reminders`.
 *
 * `RemindersView` (Tier A, `resources/js/ui/app/workspace/RemindersView.tsx`)
 * draws the all-day hour picker and the catch-up/due-soon number fields;
 * this file holds the form's own `values` one level up (its docblock's own
 * `GoalsView` shape) and supplies the one write.
 *
 * ⚠️ R1 — SAME COUNTERMEASURE AS `Ai.tsx`. `ReminderSettingsController::
 * update()` also reads `chosenWorkspace($request)`, i.e. `?workspace=` on the
 * POST's OWN query string. The action is
 * `` `/workspace/reminders${workspaceQuery}` ``, never a bare path, and no
 * `tenant_id` rides in the body.
 *
 * ⚠️ `values` STAY STRINGS ALL THE WAY TO THE WIRE, NEVER `Number(...)`ED.
 * `RemindersView`'s own docblock: an emptied box has to reach the server AS
 * an empty string, because `ConvertEmptyStringsToNull` (applied to a JSON
 * body the same as a form-encoded one) is what turns it into `null`, and
 * `null` is what fails `required` on `ReminderSettingsRequest` — the
 * distinction the request's own docblock says a typed `0` must not lose.
 * Coercing to `Number` here would turn `''` into `0`, a real value that
 * passes validation, silently defeating that rule.
 */

import React, { useState } from 'react';

import { RemindersView, type RemindersViewErrors, type RemindersViewHour, type RemindersViewValues } from '@piju/ui/components/app/workspace/RemindersView';
import { AppBarPage } from '../../../chrome/AppBarPage';
import { useChrome } from '../../../chrome/useChrome';
import { SectionShell } from '../../../app/workspace/SectionShell';
import { flash as sayFlash } from '../../../seams';
import { useFlash } from '../../../system/useFlash';
import { t } from '../../../t';
import { saved } from '../../../write';
import type { WorkspaceScreenProps } from './types';

type Props = WorkspaceScreenProps<{
  allDayHour: number;
  catchUpMinutes: number;
  dueSoonDays: number;
  maxCatchUpMinutes: number;
  maxDueSoonDays: number;
  defaultAllDayHour: number;
  hours: RemindersViewHour[];
  text: {
    reminders: string;
    dateline: string;
    allDay: string;
    allDayHint: string;
    allDayLabel: string;
    allDayNote: string;
    catchUp: string;
    catchUpHint: string;
    catchUpLabel: string;
    catchUpNote: string;
    dueSoon: string;
    dueSoonHint: string;
    dueSoonLabel: string;
    save: string;
  };
}>;

export default function Reminders(props: Props): React.ReactElement {
  const { title, url, flash, workspaceQuery, canEdit, maxCatchUpMinutes, maxDueSoonDays, hours, text } = props;

  useChrome(url, title, 'workspace-reminders');
  useFlash(flash);

  const [values, setValues] = useState<RemindersViewValues>({
    allDayHour: String(props.allDayHour),
    catchUpMinutes: String(props.catchUpMinutes),
    dueSoonDays: String(props.dueSoonDays),
  });
  const [errors, setErrors] = useState<RemindersViewErrors>({});
  const [saving, setSaving] = useState(false);

  function onChange<K extends keyof RemindersViewValues>(field: K, value: RemindersViewValues[K]): void {
    setValues((was) => ({ ...was, [field]: value }));
  }

  async function onSave(): Promise<void> {
    if (saving) return;

    setSaving(true);
    setErrors({});

    const result = await saved(`/workspace/reminders${workspaceQuery}`, {
      all_day_hour: values.allDayHour,
      catch_up_minutes: values.catchUpMinutes,
      due_soon_days: values.dueSoonDays,
    });

    setSaving(false);

    if (result.kind === 'refused') {
      setErrors({
        allDayHour: result.errors.all_day_hour?.[0],
        catchUpMinutes: result.errors.catch_up_minutes?.[0],
        dueSoonDays: result.errors.due_soon_days?.[0],
      });

      if (Object.keys(result.errors).length === 0) {
        sayFlash(result.error ?? t('settings_save_failed'), 'danger');
      }

      return;
    }

    if (result.message !== null) sayFlash(result.message, 'success');
  }

  return (
    <>
      <AppBarPage
        title={title}
        chips={
          <>
            <span>{text.dateline}</span>
          </>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <div className="tasks-pane tasks-pane--stack">
          <SectionShell>
            <RemindersView
              canEdit={canEdit}
              hours={hours}
              maxCatchUpMinutes={maxCatchUpMinutes}
              maxDueSoonDays={maxDueSoonDays}
              values={values}
              onChange={onChange}
              onSave={() => void onSave()}
              errors={errors}
              text={{
                allDay: text.allDay,
                allDayHint: text.allDayHint,
                allDayLabel: text.allDayLabel,
                allDayNote: text.allDayNote,
                catchUp: text.catchUp,
                catchUpHint: text.catchUpHint,
                catchUpLabel: text.catchUpLabel,
                catchUpNote: text.catchUpNote,
                dueSoon: text.dueSoon,
                dueSoonHint: text.dueSoonHint,
                dueSoonLabel: text.dueSoonLabel,
                save: text.save,
              }}
              allDayIcon={<i className="fas fa-clock" aria-hidden="true" />}
              catchUpIcon={<i className="fas fa-clock-rotate-left" aria-hidden="true" />}
              dueSoonIcon={<i className="fas fa-envelope" aria-hidden="true" />}
              saveIcon={<i className="fas fa-check" aria-hidden="true" />}
            />
          </SectionShell>
        </div>
      </div>
    </>
  );
}
