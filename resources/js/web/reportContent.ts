/**
 * "Report" on somebody's comment or note: ask who should look at it, send it,
 * say who received it. The web and the desktop share it; `send` is each one's
 * own way to `POST …/content-reports`, and answers `null` for a failure it has
 * already said out loud.
 *
 * The server decides in the end (`App\Services\ContentReports`): a report about
 * an admin, or in a workspace with no other admin, goes to the product's team
 * whatever was pressed, which is why the sentence after it reads the ANSWER.
 */
import { confirmThen, flash } from './seams';
import { t as translate } from './t';
import { post } from './write';

/** Three of these sentences name the product. */
const t = (key: string): string => translate(key, { app: 'PiJu' });

export interface ReportedContent {
  kind: 'comment' | 'note';
  id: number;
}

export type ReportBody = ReportedContent & { to: 'admins' | 'team' };

export function reportContent(what: ReportedContent, send: (body: ReportBody) => Promise<Record<string, unknown> | null> = overTheWeb): void {
  const go = (to: ReportBody['to']): void => {
    void send({ ...what, to }).then((answer) => {
      if (answer !== null) flash(t(answer.to === 'admins' ? 'report_sent_admins' : 'report_sent_team'), 'success');
      // A desktop window's own call rejects when main refuses or takes too long.
    }).catch(() => flash(t('report_failed'), 'danger'));
  };

  confirmThen({
    title: t('report_title'),
    body: t('report_body'),
    confirm: t('report_to_admins'),
    icon: 'fa-flag',
    other: { label: t('report_to_team'), onPress: () => go('team') },
    onConfirm: () => go('admins'),
  });
}

async function overTheWeb(body: ReportBody): Promise<Record<string, unknown> | null> {
  const result = await post('/content-reports', { ...body });

  if (result.kind === 'ok') return result.body;

  flash((result.kind === 'refused' ? result.error : null) ?? t('report_failed'), 'danger');

  return null;
}
