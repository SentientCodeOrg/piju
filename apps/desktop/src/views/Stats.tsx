/**
 * `/stats` — the desktop's own Stats, mounted from the web's own Tier A
 * `StatsView` through `read('stats')` (St of
 * `dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md`, D8).
 * Reached from the account menu's Stats row (`AccountMenu.tsx`), not the
 * rail — the web's own placement (`Stats.tsx`'s docblock: "It lives in the
 * account menu").
 *
 * ⚠️ ONLINE-ONLY, LIKE THE PHONE'S `StatsScreen.tsx`. Stats is a report over
 * the whole history — a device copy would be a second report engine — so
 * this file reads `stats`/`account/goals` straight off the server through
 * `read()`/`writeGoals()` (`packages/core/wire/online.ts`), the same calls
 * the phone makes, and draws nothing while there is no `transport`: the
 * shared `mobile_needs_connection` note (AGENTS.md's "Strings" rule), no
 * numbers. It re-reads on every mount and whenever the connection returns.
 *
 * ⚠️ GOALS OPEN IN A DIALOG, NOT INLINE — D8's own choice, over the phone's
 * (which draws `GoalsView` beneath the report in the same scroll). The
 * desktop has a real window for it, so `onEditGoals` opens `ModalLayer`
 * (`shared.tsx`, the same backdrop+Escape host the task delete and confirm
 * dialogs already use) holding the web's own `settings/GoalsView`. A failed
 * save keeps the form and what was typed, and says why, in the dialog's own
 * note row — never a `flash()`, which would close with the dialog.
 *
 * The Plan link opens the desktop route. A board's `href`
 * here is `space_path()` — a plain, RELATIVE server path (`/spaces/13-x`),
 * with no `{tenantId, spaceId}` attached (`StatsShareRow`) — so `onOpenSpace`
 * parses the leading id (`SpacePath::PATTERN`: digits, optionally a `-slug`)
 * and looks up which tenant holds that space in the local db. Held locally,
 * it opens the desktop's own board route, the same `{kind:'board',…}` every
 * other screen's `onOpenSpace` already sets (`DesktopTaskPanel.tsx`). Not
 * held (another workspace this device has not synced, or a stale link),
 * it falls back to the browser at `DESKTOP_BASE_URL + href` — the same
 * split `DesktopTaskPanel.tsx`'s `inBrowser()` and `AccountMenu.tsx`'s own
 * fallback already draw for a link this app cannot yet answer itself.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Pressable, View } from '@piju/ui';
import type { Db } from '@piju/core/store/db';
import type { Transport } from '@piju/core/wire/types';
import { OnlineError, read, writeGoals } from '@piju/core/wire/online';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { StatsView, type StatsProps } from '@piju/ui/components/app/StatsView';
import { GoalsView, type GoalsFormValues, type GoalsLabels } from '@piju/ui/components/settings/GoalsView';
import type { SelectOption } from '@piju/ui/components/settings/Select';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { AppBarPage } from '../../../../resources/js/web/chrome/AppBarPage';
import { Heading, ModalLayer, useWorkStyles, type WorkLabels } from './shared';
import { desktopLocale } from '../screens/workLabels';
import { DESKTOP_BASE_URL } from '../session/session';

interface GoalsAnswer {
  today: string;
  week: string;
  chosen: boolean;
  graceOptions: SelectOption[];
  labels: GoalsLabels;
  values: GoalsFormValues;
}

/** The failure's own words for a real server answer; the shared note only for no connection at all. */
function failureNote(error: unknown, fallback: string): string {
  return error instanceof OnlineError && error.status !== null ? error.message : fallback;
}

/** `/spaces/13-marketing-site` (or `/spaces/13`) → `13`, `SpacePath::PATTERN`'s own shape. Anything else: `null`. */
function spaceIdFrom(href: string): number | null {
  const match = /^\/spaces\/(\d+)(?:-|$)/.exec(href);
  return match ? Number(match[1]) : null;
}

export function Stats({ db, online, transport, labels, revision, onOpenBoard, onOpenPlan }: {
  db: Db; online: boolean; transport?: Transport; labels: WorkLabels; revision?: number; onOpenBoard(tenantId: number, spaceId: number): void; onOpenPlan(): void;
}) {
  const words = taskDetailLabels(desktopLocale());
  const cardStyles = useWorkStyles();
  const [stats, setStats] = useState<StatsProps | null>(null);
  const [goals, setGoals] = useState<GoalsAnswer | null>(null);
  const [values, setValues] = useState<GoalsFormValues | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof GoalsFormValues, string>>>({});
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const live = online && transport !== undefined;
  const ready = live && error === null && stats !== null;

  // A slow answer that lands after a later one is not the current read — ignored rather than shown.
  const requestId = useRef(0);
  const load = useCallback(() => {
    if (transport === undefined) return;
    const id = ++requestId.current;
    void Promise.all([read<StatsProps>(transport, 'stats'), read<GoalsAnswer>(transport, 'account/goals')])
      .then(([report, mine]) => {
        if (requestId.current !== id) return;
        setStats(report);
        setGoals(mine);
        setValues(mine.values);
        setErrors({});
        setError(null);
      })
      .catch((thrown: unknown) => {
        if (requestId.current !== id) return;
        setError(failureNote(thrown, words.needsConnection));
      });
  }, [transport, words.needsConnection]);

  useEffect(() => { if (live) load(); }, [live, load, revision]);
  // A dialog open on a connection that just dropped would work offline, and the goals it holds could be stale.
  useEffect(() => { if (!live) setDialogOpen(false); }, [live]);

  const write = (body: GoalsFormValues | null): void => {
    if (transport === undefined) return;
    void writeGoals(transport, body, mintIdempotencyKey())
      .then((answer) => {
        const fields = answer.errors ?? {};
        setErrors(Object.fromEntries(Object.entries(fields).map(([key, lines]) => [key, lines[0]])));
        setNote(answer.message);
        // The server's own confirmation stays on screen — a re-read never wipes it, as on the phone.
        if (answer.ok) load();
      })
      // A failed save keeps the dialog, the form and what was typed, and says why.
      .catch((thrown: unknown) => setNote(failureNote(thrown, words.needsConnection)));
  };

  const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;
  const onOpenSpace = (href: string): void => {
    const inBrowser = () => { void openUrl(`${DESKTOP_BASE_URL}${href}`).catch(() => {}); };
    const spaceId = spaceIdFrom(href);
    if (spaceId === null) { inBrowser(); return; }
    void db.get<{ tenant_id: number }>('select tenant_id from spaces where id = ? limit 1', [spaceId])
      .then(row => { if (row) onOpenBoard(row.tenant_id, spaceId); else inBrowser(); })
      .catch(inBrowser);
  };
  const openGoals = (): void => { if (live) setDialogOpen(true); };

  return (
    <>
      <AppBarPage
        title={labels.stats}
        heading={null}
        chips={ready ? (
          <>
            <span>{stats!.labels.dateline}</span>
            {stats!.streakChip !== null && (
              <>
                <span className="dot" />
                <span className="tasks-stats-chip">
                  <i className="fas fa-fire" aria-hidden="true" />
                  {stats!.streakChip}
                </span>
              </>
            )}
          </>
        ) : null}
        actions={ready ? (
          <button type="button" className="nl-btn nl-btn-ghost nl-btn-sm" onClick={openGoals}>
            <i className="fas fa-bullseye" aria-hidden="true" />
            {stats!.labels.editGoals}
          </button>
        ) : null}
      />
      <div className="tasks-shell tasks-shell--page">
        <div className="tasks-pane tasks-pane--stack tasks-stats">
          {(!live || error !== null) && <p data-testid="stats-offline">{!live ? words.needsConnection : error}</p>}
          {ready && (
            <StatsView
              {...stats!}
              icon={icon}
              onEditGoals={openGoals}
              onOpenPlan={onOpenPlan}
              onOpenSpace={onOpenSpace}
            />
          )}
        </div>
      </div>
      {live && dialogOpen && goals !== null && values !== null && (
        <ModalLayer labels={labels} onCancel={() => setDialogOpen(false)}>
          <View style={[cardStyles.card, { gap: 16 } as const]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' } as const}>
              <Heading>{goals.labels.numbersHeading}</Heading>
              <Pressable role="button" accessibilityLabel={labels.cancel} onPress={() => setDialogOpen(false)}>
                {icon('fas fa-xmark')}
              </Pressable>
            </View>
            <GoalsView
              key={JSON.stringify(goals.values)}
              today={goals.today}
              week={goals.week}
              chosen={goals.chosen}
              graceOptions={goals.graceOptions}
              labels={{ ...goals.labels, note: note ?? goals.labels.note }}
              values={values}
              errors={errors}
              onChange={(field, value) => setValues({ ...values, [field]: value })}
              onSave={() => write(values)}
              onReset={() => write(null)}
              testID="stats-goals"
            />
          </View>
        </ModalLayer>
      )}
    </>
  );
}
