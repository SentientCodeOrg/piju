/**
 * `/trash` — the desktop's own bin, mounted from the shared `TrashView` over
 * `packages/core/wire/online.ts`'s `bin()`/`binAct()` (T of
 * dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md).
 *
 * Server Trash is fetched online. An unsent local delete has a snapshot in
 * `local_task_trash`, so offline Trash can restore it before the queue claims
 * the command. Once sent, recovery goes through the server's Trash.
 *
 * ⚠️ THE BEHAVIOURAL REFERENCE IS `resources/js/web/screens/Trash.tsx`, and
 * every branch it has, this has too, minus the one it cannot: there is no
 * offline outbox on the desktop (`binAct` throws {@link OnlineError} on any
 * refusal — it never fabricates the web's `queued: true}`), so the `queued`
 * branch simply does not exist here, matching the phone's own `BinScreen.tsx`,
 * whose `act()` has none either.
 *
 * ⚠️ `remainingFor`/THE SELECTION RULES ARE `resources/js/web/app/trashShape.ts`,
 * SHARED WITH THE WEB — not re-derived here. `reportOn` (`@piju/ui/trash-report`)
 * is the same tally sentence every host prints.
 *
 * ⚠️ CONFIRMATIONS GO THROUGH THE WEB'S OWN `confirmThen` (`resources/js/web/
 * seams.ts`), UNMODIFIED — `apps/desktop/src/chrome/ConfirmSlot.tsx` is
 * mounted globally in `Shell.tsx` and answers exactly what it asks, the same
 * way `SettingsWorkspace.tsx`/`Mine.tsx`'s own bulk-delete already do. `flash`
 * is the desktop's own (`../chrome/FlashHost`), matching `Activity.tsx`'s
 * import — the web's `seams.flash()` writes to a DIFFERENT store `FlashHost`
 * also reads (see that file's own docblock), but a container mounted here
 * calls its own.
 *
 * ⚠️ NO "EMPTY THE TRASH" WHILE A SEARCH NARROWS THE LIST, and never off a
 * board tab either — well, it IS offered off a board tab, but `emptyBin`
 * carries `space.spaceId` so it only ever empties that board's own bin
 * (`packages/core/wire/online.ts`'s `binAct`'s `empty.spaceId`,
 * `TrashController::empty()`'s own `space_id`-scoped resolution). The web/
 * phone's reason for standing down under a search is unchanged: the endpoint
 * empties the whole (possibly board-scoped) bin, not the rows a search left
 * on screen.
 *
 * ⚠️ REVIEW H1: `selected` IS CLEARED ON EVERY SEARCH, TOO — not only on a
 * successful act. `onSearch`/`onClearSearch` re-read a DIFFERENT list; a row
 * ticked before a search narrowed it out of view stayed ticked underneath, so
 * a bulk purge fired against ids the reader could no longer see on screen.
 * `DesktopWork.tsx` also keys this component on `route.space?.spaceId ?? 'all'`
 * for the same reason: switching from one board's bin to another (or to the
 * unscoped one) must not carry a selection or a search term across a remount
 * that looks, to React, like the same component staying put.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { bin, binAct, OnlineError, type BinItem, type BinKind } from '@piju/core/wire/online';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { pendingTaskDeletes, restorePendingTaskDelete } from '@piju/core/store/queue';
import type { Db } from '@piju/core/store/db';
import type { Transport } from '@piju/core/wire/types';
import { TrashView, type TrashViewItem } from '@piju/ui/components/TrashView';
import { reportOn, type Tally } from '@piju/ui/trash-report';
import { taskDetailLabels, taskDetailT } from '@piju/ui/task-detail-labels';
import { anyActionable, kindsFor, type KindFilter, remainingFor, rowKey, selectableIds, splitKeys, toggleSelection } from '../../../../resources/js/web/app/trashShape';
import { confirmThen } from '../../../../resources/js/web/seams';
import { AppBarPage } from '../../../../resources/js/web/chrome/AppBarPage';
import { t as webT, tChoice } from '../../../../resources/js/web/t';
import { flash } from '../chrome/FlashHost';
import { desktopLocale } from '../screens/workLabels';
import type { WorkLabels } from './shared';

export function Trash({ initialKind, db, online, transport, space, labels, onChanged, onOpenBoard }: {
  /** Opens the bin already filtered (the Notes masthead's "Deleted notes"). */
  initialKind?: 'note' | 'task';
  db: Db;
  online: boolean;
  transport?: Transport;
  /** Set only on a board's own tab (`route.space`) — narrows the read and scopes "Empty the trash" to this board alone. */
  space?: { tenantId: number; spaceId: number };
  labels: WorkLabels;
  /** Bumped after a write that moved anything, so the rest of the app (task counts, a restored row's list) sees it — and pulls a fresh sync, the offline note's own promise that a restore reappears. */
  onChanged?(): void;
  /** M2: the board tab's own "← Board" back action, `SpaceMast.php:128-160`'s own placement — absent, no board to return to (the unscoped bin). */
  onOpenBoard?(tenantId: number, spaceId: number): void;
}) {
  const t = taskDetailT(desktopLocale());
  const words = taskDetailLabels(desktopLocale());
  const live = online && transport !== undefined;

  const [list, setList] = useState<{ items: BinItem[]; term: string | null; retentionDays: number; maxSearch: number } | null>(null);
  const [term, setTerm] = useState<string | null>(null);
  // ⚠️ THE FILTER IS WHAT THE SERVER IS ASKED FOR: `kinds` means exactly the kinds listed, on the
  // read AND on every act, so Empty on "Tasks" never reaches a note.
  const [kind, setKind] = useState<KindFilter>(initialKind ?? 'all');
  const KINDS: BinKind[] = kindsFor(kind);
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<Awaited<ReturnType<typeof pendingTaskDeletes>>>([]);
  const refreshPending = useCallback(() => {
    void pendingTaskDeletes(db, space?.spaceId).then(setPending).catch(() => setPending([]));
  }, [db, space?.spaceId]);
  useEffect(refreshPending, [refreshPending, online]);

  // M2: this board's own name, read off this device's own store (`db`, the
  // one prop every self-fetching screen already takes) — the same row
  // `enrich()` (`Activity.tsx`) joins a board subject against. Absent while
  // it loads, or off the unscoped bin: the title falls back to plain "Trash".
  const [boardName, setBoardName] = useState<string | null>(null);
  useEffect(() => {
    if (space === undefined) { setBoardName(null); return; }
    let alive = true;
    void db.get<{ name: string }>(
      'select name from spaces where tenant_id = ? and id = ?', [space.tenantId, space.spaceId]
    ).then((row) => { if (alive) setBoardName(row?.name ?? null); }).catch(() => undefined);
    return () => { alive = false; };
  }, [db, space?.tenantId, space?.spaceId]);

  // A slow answer that lands after a later one (a search term typed while
  // one read is in flight) is not the current read — ignored, same guard
  // `Stats.tsx`/`Activity.tsx` use for their own online reads.
  const requestId = useRef(0);
  const load = useCallback(() => {
    if (transport === undefined) return;
    const id = ++requestId.current;
    void bin(transport, term, space?.spaceId, KINDS).then((answer) => {
      if (requestId.current !== id) return;
      setList(answer);
      setFailed(false);
    }).catch(() => { if (requestId.current === id) setFailed(true); });
  }, [transport, term, space?.spaceId, kind]);

  useEffect(() => { if (live) load(); }, [live, load]);
  // Nothing to draw once the connection is gone — see this file's own docblock.
  useEffect(() => { if (!live) { setList(null); setFailed(false); } }, [live]);

  /**
   * One act, its sentence, and — when anything moved — a re-read plus
   * `onChanged`, which the caller wires to a real sync pull (the offline
   * note's own promise: a restore PULLS, so the task comes back into this
   * device's own lists — see `packages/core/store/store.ts`'s `applyPull()`).
   *
   * ⚠️ NO `queued` BRANCH — see this file's own docblock. `binAct` throws
   * {@link OnlineError} on any refusal; there is nothing here to distinguish
   * from a plain failure.
   */
  const act = (what: Parameters<typeof binAct>[1], tell: (tally: Tally) => boolean): void => {
    if (transport === undefined) return;
    void binAct(transport, what, mintIdempotencyKey())
      .then((tally) => {
        if (!tell(tally as Tally)) return;
        setSelected(new Set());
        load();
        onChanged?.();
      })
      .catch((error: unknown) => {
        flash(error instanceof OnlineError && error.status !== null ? error.message : words.needsConnection, 'danger');
      });
  };

  const single = (done: string) => (): boolean => { flash(done); return true; };
  /** ⚠️ A REFUSAL (`status === 'danger'`, i.e. `done === 0`) KEEPS THE SELECTION — the reader's own aim, not cleared over a shot that missed. */
  const tallied = (tally: Tally): boolean => {
    const report = reportOn(tally, t);
    flash(report.message, report.status);

    return report.status !== 'danger';
  };

  // A row's key is its id, or minus the note's id: see `rowKey()`.
  const restore = (key: number): void =>
    key < 0 ? act({ restoreNote: -key }, single(webT('note_restored'))) : act({ restore: key }, single(t('trash_restored')));

  const purge = (key: number): void =>
    confirmThen({
      title: t('trash_confirm_purge'),
      confirm: t('trash_purge_go'),
      danger: true,
      costs: [t('trash_purge_cost')],
      icon: 'fa-trash',
      onConfirm: () => act(key < 0 ? { purgeNote: -key } : { purge: key }, single(t('trash_purged'))),
    });

  const bulkRestore = (ids: number[]): void => {
    if (ids.length === 0) return;
    const { taskIds, noteIds } = splitKeys(ids);
    act({ bulk: 'restore', ids: taskIds, noteIds, kinds: KINDS }, tallied);
  };

  const bulkPurge = (ids: number[]): void => {
    if (ids.length === 0) return;
    confirmThen({
      title: t('trash_confirm_purge_many'),
      costs: [t('trash_purge_many_cost')],
      confirm: t('trash_purge_go'),
      icon: 'fa-trash',
      danger: true,
      onConfirm: () => {
        const { taskIds, noteIds } = splitKeys(ids);
        act({ bulk: 'purge', ids: taskIds, noteIds, kinds: KINDS }, tallied);
      },
    });
  };

  const emptyBin = (): void =>
    confirmThen({
      title: t('trash_confirm_empty'),
      costs: [t('trash_empty_cost')],
      confirm: t('trash_empty_go'),
      icon: 'fa-trash',
      danger: true,
      onConfirm: () => act({ empty: true, spaceId: space?.spaceId, kinds: KINDS }, tallied),
    });

  // M2: `Board · Trash`, `TrashController::screen()`'s own title —
  // `space.name . ' · ' . t('trash')`. Plain "Trash" until the board's name
  // has loaded, or off the unscoped bin.
  const title = space !== undefined && boardName !== null ? `${boardName} · ${labels.trash}` : labels.trash;

  if (!live) {
    return (
      <>
        <AppBarPage title={title} />
        <div className="tasks-shell tasks-shell--page">
          {pending.length === 0 && <p data-testid="trash-offline">{words.needsConnection}</p>}
          {pending.map(item => <div key={item.seq} className="tasks-trash-row">
            <span>{item.title}</span>
            <button type="button" onClick={() => { void restorePendingTaskDelete(db, item.seq).then(restored => {
              if (restored) { flash(t('trash_restored')); refreshPending(); onChanged?.(); }
            }); }}>{t('trash_restore')}</button>
          </div>)}
        </div>
      </>
    );
  }

  // L3: a real answer refused or unreachable, as distinct from no connection
  // at all — `desktop_retry`'s own idiom (`SpaceSettingsHost.tsx`/
  // `SettingsMirror.tsx`'s own "Try again" button), rather than a note that
  // gives the reader nothing to do about it.
  if (failed) {
    return (
      <>
        <AppBarPage title={title} />
        <div className="tasks-shell tasks-shell--page">
          <p role="alert" data-testid="trash-offline">{words.needsConnection}</p>
          <button type="button" onClick={load}>{webT('desktop_retry')}</button>
        </div>
      </>
    );
  }

  if (list === null) {
    return (
      <>
        <AppBarPage title={title} />
        <div className="tasks-shell tasks-shell--page" />
      </>
    );
  }

  const actionable = anyActionable(list.items);
  const viewItems: TrashViewItem[] = list.items.map((item) => {
    const left = remainingFor(item, t);

    return {
      id: rowKey(item),
      title: item.title,
      spaceName: item.space_name,
      subtasks: item.subtask_count > 0 ? t('trash_subtasks', { count: item.subtask_count }) : undefined,
      deletedBy: item.deleted_by_you
        ? t('trash_deleted_by_you')
        : item.deleted_by === null ? undefined : t('trash_deleted_by', { name: item.deleted_by }),
      remaining: left.text,
      urgent: left.urgent,
      actionable: item.viewer_can_restore,
      selectLabel: t('trash_select_row', { title: item.title }),
      kindLabel: item.kind === 'note' ? webT('trash_kind_note') : undefined,
      kindIcon: item.kind === 'note' ? <i className="fas fa-note-sticky" aria-hidden="true" /> : undefined,
      restoreIcon: <i className="fas fa-trash-arrow-up" aria-hidden="true" />,
      purgeIcon: <i className="fas fa-trash-can" aria-hidden="true" />,
    };
  });

  // L1: the same count chip the web draws — `TasksTrashController`'s own
  // `task_count_bare`/`trash_match_count` choice strings (root `js` group,
  // read through `tChoice`, not the curated `taskDetailT` bundle, which does
  // not carry a Laravel choice string).
  // G4: a bin holding notes counts items, not tasks.
  const countWord = list.term !== null ? 'trash_match_count'
    : kind === 'note' ? 'trash_note_count'
    : kind === 'all' && list.items.some(item => item.kind === 'note') ? 'trash_item_count' : 'task_count_bare';

  return (
    <>
      <AppBarPage
        title={title}
        chips={
          <>
            <span><strong>{list.items.length}</strong> {tChoice(countWord, list.items.length)}</span>
            <span className="dot app-bar-aside" />
            <span>{t('trash_intro', { days: list.retentionDays })}</span>
          </>
        }
        actions={
          space !== undefined || (actionable && term === null) ? (
            <>
              {/* M2: the web's own "← Board" back action (`TrashController::screen()`'s `space.path`). */}
              {space !== undefined && (
                <button className="nl-btn nl-btn-ghost nl-btn-sm" type="button" onClick={() => onOpenBoard?.(space.tenantId, space.spaceId)}>
                  <i className="fas fa-arrow-left" />
                  {boardName ?? labels.boards}
                </button>
              )}

              {actionable && term === null && (
                <button
                  className="nl-btn nl-btn-ghost nl-btn-sm tasks-trash-danger"
                  type="button"
                  onClick={emptyBin}
                >
                  <i className="fas fa-dumpster-fire" />
                  {t('trash_empty_all')}
                </button>
              )}
            </>
          ) : undefined
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <TrashView
          kindFilter={{
            value: kind,
            onChange: (next) => { setKind(next); setSelected(new Set()); },
            labels: { all: webT('trash_filter_all'), task: webT('trash_filter_tasks'), note: webT('trash_filter_notes') },
          }}
          items={viewItems}
          term={list.term}
          maxSearch={list.maxSearch}
          selected={selected}
          onToggle={(id) => setSelected((was) => toggleSelection(was, id))}
          onSelectAll={() => setSelected(new Set(selectableIds(list.items)))}
          onClearSelection={() => setSelected(new Set())}
          // H1: a search reads a DIFFERENT list — a row ticked before it
          // narrows out of view must not stay armed for a bulk act the
          // reader can no longer see.
          onSearch={(draft) => { setTerm(draft.trim() === '' ? null : draft); setSelected(new Set()); }}
          onClearSearch={() => { setTerm(null); setSelected(new Set()); }}
          onRestore={restore}
          onPurge={purge}
          onBulkRestore={bulkRestore}
          onBulkPurge={bulkPurge}
          searchPlaceholder={t('trash_search')}
          searchLabel={t('search')}
          dismissLabel={t('search_clear')}
          dismissIcon={<i className="fas fa-xmark" aria-hidden="true" />}
          emptyMessage={t('trash_empty')}
          emptyHint={t('trash_intro', { days: list.retentionDays })}
          emptyIcon={<i className="fas fa-trash-can" aria-hidden="true" />}
          noResultsMessage={list.term === null ? undefined : t('trash_no_results', { term: list.term })}
          noResultsIcon={<i className="fas fa-circle-question" aria-hidden="true" />}
          noRepeatNote={t('trash_no_repeat')}
          noRepeatIcon={<i className="fas fa-rotate-left" aria-hidden="true" />}
          restoreLabel={t('trash_restore')}
          purgeLabel={t('trash_purge')}
          selectAllLabel={t('trash_select_all')}
          selectedWord={t('trash_selected')}
          clearSelectionLabel={t('trash_clear_selection')}
        />
      </div>
    </>
  );
}
