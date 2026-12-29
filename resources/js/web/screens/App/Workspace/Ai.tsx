/**
 * `App/Workspace/Ai` — the container. `GET /workspace/ai`.
 *
 * `AiView` (Tier A, `resources/js/ui/app/workspace/AiView.tsx`) draws the
 * no-key notice, the enabled switch, the instructions box and the spend
 * line; this file holds the form's own `values` one level up (its docblock's
 * own shape, matching `GoalsView`) and supplies the one write.
 *
 * ⚠️ R1 — THE MOST DANGEROUS LINE ON THIS SCREEN. `AiSettingsController::
 * update()` reads its target workspace from `$request->query('workspace')`
 * on the POST's OWN query string, never from a body field — a `tenant_id`
 * in the body would be silently ignored and the write would land in the
 * session's workspace, with a 200 and a success flash, while the page named
 * another. So the action is built as `` `/workspace/ai${workspaceQuery}` ``,
 * never a bare `/workspace/ai`, and no `tenant_id` rides in the body.
 *
 * ⚠️ `values` IS NOT RE-SEEDED FROM A POST-SAVE RELOAD. `update()` truncates
 * `instructions` server-side (`mb_substr(…, 0, MAX_INSTRUCTIONS)`) and trims
 * it, so the canonical stored value can differ from what was typed by a
 * trailing edge nobody will notice — not worth a round trip back through
 * `useState`'s one-time initialiser, which a `router.visit` reload would not
 * even reach. The local `values` already equal what was just sent, which is
 * what the reader is looking at either way.
 */

import React, { useState } from 'react';

import { AiView, type AiViewValues } from '@piju/ui/components/app/workspace/AiView';
import { AppBarPage } from '../../../chrome/AppBarPage';
import { useChrome } from '../../../chrome/useChrome';
import { SectionShell } from '../../../app/workspace/SectionShell';
import { flash as sayFlash } from '../../../seams';
import { useFlash } from '../../../system/useFlash';
import { t } from '../../../t';
import { saved } from '../../../write';
import type { WorkspaceScreenProps } from './types';

type Props = WorkspaceScreenProps<{
  aiEnabled: boolean;
  aiInstructions: string;
  /** D6: notes reach the AI only with this second switch on too. */
  aiNotesEnabled: boolean;
  aiHasApiKey: boolean;
  spendLine: string;
  noKeyNotice: string | null;
  instructionsMaxLength: number;
  text: {
    aiAssist: string;
    dateline: string;
    intro: string;
    breakHeading: string;
    enabledLabel: string;
    enabledHint: string;
    notesEnabledLabel: string;
    notesEnabledHint: string;
    instructionsLabel: string;
    instructionsPlaceholder: string;
    instructionsHint: string;
    save: string;
    readOnly: string;
  };
}>;

export default function Ai(props: Props): React.ReactElement {
  const { title, url, flash, workspaceQuery, canEdit, aiHasApiKey, noKeyNotice, spendLine, instructionsMaxLength, text } = props;

  useChrome(url, title, 'workspace-ai');
  useFlash(flash);

  const [values, setValues] = useState<AiViewValues>({ enabled: props.aiEnabled, instructions: props.aiInstructions, notes: props.aiNotesEnabled });
  const [saving, setSaving] = useState(false);

  function onChange<K extends keyof AiViewValues>(field: K, value: AiViewValues[K]): void {
    setValues((was) => ({ ...was, [field]: value }));
  }

  async function onSave(): Promise<void> {
    // `AiView` draws no `disabled` state of its own (no such prop) — guarded
    // here instead so a second press while the first is in flight is a no-op.
    if (saving) return;

    setSaving(true);

    const result = await saved(`/workspace/ai${workspaceQuery}`, {
      ai_enabled: values.enabled,
      ai_instructions: values.instructions,
      ...(values.notes === undefined ? {} : { ai_notes_enabled: values.notes }),
    });

    setSaving(false);

    if (result.kind === 'refused') {
      sayFlash(result.error ?? t('settings_save_failed'), 'danger');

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
            <AiView
              canEdit={canEdit}
              aiHasApiKey={aiHasApiKey}
              noKeyNotice={noKeyNotice}
              spendLine={spendLine}
              instructionsMaxLength={instructionsMaxLength}
              values={values}
              onChange={onChange}
              onSave={() => void onSave()}
              text={{
                intro: text.intro,
                breakHeading: text.breakHeading,
                enabledLabel: text.enabledLabel,
                enabledHint: text.enabledHint,
                notesEnabledLabel: text.notesEnabledLabel,
                notesEnabledHint: text.notesEnabledHint,
                instructionsLabel: text.instructionsLabel,
                instructionsPlaceholder: text.instructionsPlaceholder,
                instructionsHint: text.instructionsHint,
                save: text.save,
                readOnly: text.readOnly,
              }}
              introIcon={<i className="fas fa-building" aria-hidden="true" />}
              breakIcon={<i className="fas fa-wand-magic-sparkles" aria-hidden="true" />}
              saveIcon={<i className="fas fa-check" aria-hidden="true" />}
            />
          </SectionShell>
        </div>
      </div>
    </>
  );
}
