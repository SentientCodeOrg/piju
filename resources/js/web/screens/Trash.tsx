/**
 * The bin: everything deleted that this reader may still get back.
 *
 * ⚠️ THIS IS THE CONTAINER, NOT THE SCREEN. Everything a reader sees between
 * the app bar and the page edge — the search field, the empty states, the row
 * list, the bulk bar — is `../../ui/TrashView`, a Tier A component that takes
 * props and callbacks and knows nothing below. This file is what is left once
 * that moved out: Inertia (`useChrome`), the transport (`fetch`, the CSRF
 * token), the confirm dialog and the flash — the container/view rule
 * dev-docs/2026-09-05-pijuapp-react-frontend.md §18 states as mandatory before
 * a second screen crosses, proved here on the first one to re-cross it.
 *
 * ⚠️ THE APP BAR STAYS HERE, ON PURPOSE. `AppBarPage` portals into anchors the
 * shell's bar draws — `ReactDOM.createPortal` has no native counterpart at
 * all, so the masthead was never a candidate for the view. The bar itself,
 * the rail and the rest of the chrome are the shell's (`../chrome/Shell.tsx`,
 * plan §20); this screen names its title, its chips and its actions and
 * nothing else about them.
 *
 * ⚠️ THE WRITES GO THROUGH THE SAME JSON ENDPOINTS THE BLADE PAGE USED, not
 * through `router.post`. An Inertia write that fails offline meets
 * `transport-interceptor.js`'s fabricated `202 {"queued":true}` — a 2xx with no
 * Inertia header, which the client reads as "the server sent you somewhere
 * else" and turns into a hard navigation, blanking the page. Keeping `fetch`
 * keeps the offline outbox working exactly as it does today and leaves the
 * queue itself to move in Phase 4.
 *
 * ⚠️ WHICH MEANS THIS SCREEN READS `queued` ITSELF, exactly as the twelve
 * vanilla modules that talk to that interceptor do. It is not an Inertia
 * concern and there is no library half to wait for: a 2xx carrying that flag is
 * a write the outbox took, and a screen that does not look at it reports the
 * one thing that definitely did not happen — a failure.
 *
 * ⚠️ `selected` LIVES HERE, NOT IN THE VIEW, EVEN THOUGH IT NEVER TOUCHES
 * TRANSPORT. It is cleared on more outcomes than "the list changed" — a queued
 * write clears it with nothing to refetch, a refusal must not — and that is
 * knowledge about an async outcome no Tier A component should have to hold.
 * See `TrashView`'s own docblock.
 *
 * ⚠️ THE SEARCH FORM IS GONE, AND WITH IT A REAL `<form method="get">`
 * NAVIGATION. `onSearch`/`onClearSearch` below build the same URL the form's
 * `action` + hidden `view` input used to and assign `window.location.href` —
 * a full page load, exactly as the form produced, not an Inertia visit. This
 * was never an Inertia-driven search and re-crossing the screen is not the
 * moment to make it one.
 */

import { router } from '@inertiajs/react';
import React, { useMemo, useState } from 'react';

import { TrashView, type TrashViewItem } from '@piju/ui/components/TrashView';
import { AppBarPage } from '../chrome/AppBarPage';
import { useChrome } from '../chrome/useChrome';
import { confirmThen, flash } from '../seams';
import { t, tChoice } from '../t';
import { reportOn, type Tally } from '../trash-report';
import { anyActionable, kindFromQuery, kindsFor, remainingFor, rowKey, selectableIds, splitKeys, toggleSelection } from '../app/trashShape';

interface Item {
  kind: 'task' | 'note';
  id: number;
  title: string;
  space_name: string;
  subtask_count: number;
  deleted_by: string | null;
  deleted_by_you: boolean;
  days_left: number | null;
  viewer_can_restore: boolean;
}

interface Props {
  items: Item[];
  space: { id: number; name: string; path: string } | null;
  term: string | null;
  retentionDays: number;
  maxSearch: number;
  /** Where this screen is, so the chrome the document drew can follow it. */
  url: string;
}

/** What an endpoint on this screen can say back, beyond the tally itself. */
interface Answer {
  ok: boolean;
  tally: Tally;
  /**
   * The write never left the machine.
   *
   * ⚠️ `transport-interceptor.js` FABRICATES `202 {"success":true,"queued":true}`
   * for a write it has put in the outbox, and every vanilla module in this
   * product reads that flag — `board-dnd.js:282`, `web/completeToggle.ts`,
   * `list-dnd.js:1108`. Without it a queued restore is a 2xx with no counts,
   * which `reportOn` reads as `done === 0` and prints in danger red as
   * "Nothing could be done" over a write that WAS accepted.
   */
  queued: boolean;
  /** The server's own reason for a refusal — `{success:false,error:".."}`. */
  reason: string | null;
}

async function post(url: string, body: Record<string, unknown>): Promise<Answer> {
  const token = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') ?? '';

  const answer = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'X-CSRF-TOKEN': token,
    },
    body: JSON.stringify(body),
  });

  // ⚠️ THE BODY IS THE REPORT, AND A NON-JSON ANSWER IS NOT A CRASH. A lapsed
  // session answers these endpoints with a redirect to the sign-in page, whose
  // body is HTML; `reportOn` then has an empty tally, which reads as
  // `trash_bulk_none` rather than as an unhandled rejection.
  const payload: Record<string, unknown> = await answer
    .json()
    .catch((): Record<string, unknown> => ({}));

  const reason = typeof payload.error === 'string' && payload.error !== '' ? payload.error : null;

  return {
    ok: answer.ok,
    tally: payload as Tally,
    queued: payload.queued === true,
    reason,
  };
}

export default function Trash({
  items: allItems,
  space,
  term,
  retentionDays,
  maxSearch,
  url,
}: Props): React.ReactElement {
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  // ⚠️ THE FILTER LIVES IN THE URL (`?kind=`) so a link opens it. The server sends both kinds; the
  // list narrows here, and every act names only the visible kinds — Empty on "Tasks" never reaches notes.
  const [kind, setKind] = useState(() => kindFromQuery(window.location.search));
  const KINDS = kindsFor(kind);
  const items = useMemo(() => (kind === 'all' ? allItems : allItems.filter((item) => item.kind === kind)), [allItems, kind]);

  const pickKind = (next: typeof kind): void => {
    setKind(next);
    setSelected(new Set());

    const query = new URLSearchParams(window.location.search);

    if (next === 'all') query.delete('kind');
    else query.set('kind', next);

    const search = query.toString();

    window.history.replaceState(window.history.state, '', window.location.pathname + (search === '' ? '' : `?${search}`));
  };

  const title = space === null ? t('trash') : `${space.name} · ${t('trash')}`;

  // ⚠️ THE RAIL AND THE TAB FOLLOW THE SCREEN, WHICH THEY DO NOT DO BY
  // THEMSELVES. Both were drawn by Blade when the document loaded and an
  // Inertia visit never touches them again. See `useChrome`.
  useChrome(url, title, 'trash');

  // Whether ANY row on this page can be acted on. It decides the selection
  // column and the bar — a reader with view rights everywhere sees a list and
  // no controls at all, which is the honest rendering of what they may do.
  const actionable = useMemo(() => anyActionable(items), [items]);
  const selectable = useMemo(() => selectableIds(items), [items]);

  const toggle = (id: number): void => setSelected((was) => toggleSelection(was, id));

  /**
   * ⚠️ A RELOAD RATHER THAN REMOVING THE ROW BY HAND. The Blade page spliced
   * the DOM itself; asking the server what the bin holds now is the same answer
   * without a second copy of the list to keep in step.
   */
  const refresh = (): void => router.reload({ only: ['items'] });

  /**
   * Do one thing to the bin and say what came of it.
   *
   * ⚠️ FOUR OUTCOMES, NOT TWO. A refusal carries the server's own sentence and
   * must print it — `save_failed` over "This task has live sub-tasks" sends the
   * reader to look for a network fault. A HELD write is a success that changed
   * nothing yet, so it says so and leaves the list alone. And a call that was
   * accepted but did nothing — every row refused — must not clear the selection
   * the reader would need to try again.
   */
  const act = (endpoint: string, body: Record<string, unknown>, tell: (tally: Tally) => boolean): void => {
    void post(endpoint, body).then((answer) => {
      if (!answer.ok) {
        flash(answer.reason ?? t('save_failed'), 'danger');

        return;
      }

      if (answer.queued) {
        // The outbox has it. Nothing on the server has moved, so there is
        // nothing to re-read and no row to take away.
        setSelected(new Set());
        flash(t('outbox_saved_here'), 'warning');

        return;
      }

      if (!tell(answer.tally)) return;

      setSelected(new Set());
      refresh();
    });
  };

  /**
   * A single row's act, which the endpoint answers for with `success` alone.
   *
   * ⚠️ IT READS THE PAYLOAD RATHER THAN THE STATUS. `POST /items/{id}/purge`
   * answers 422 when the live-child guard held the task back, so a 2xx here
   * really is the act — but `success` is what every one of these endpoints
   * states, and believing the status code alone is what would let a future
   * `200 {"success":false}` print "Deleted permanently" over nothing.
   */
  const single = (done: string) => (tally: Tally): boolean => {
    if ((tally as { success?: unknown }).success === false) {
      flash(t('save_failed'), 'danger');

      return false;
    }

    flash(done);

    return true;
  };

  const tallied = (tally: Tally): boolean => {
    const report = reportOn(tally, t);

    flash(report.message, report.status);

    // Nothing moved, so the selection is still the thing the reader wanted to
    // act on. Clearing it here is taking their aim away over a failed shot.
    return report.status !== 'danger';
  };

  // A row's key is its id, or minus the note's id: see `rowKey()`.
  const restore = (key: number): void =>
    key < 0
      ? act(`/notes/${-key}/restore`, {}, single(t('note_restored')))
      : act(`/items/${key}/restore`, {}, single(t('trash_restored')));

  /**
   * ⚠️ EVERY ONE OF THESE CARRIES ITS `costs` SENTENCE, AND THE PORT DROPPED
   * ALL THREE. "Delete this permanently?" over a task with eleven sub-tasks and
   * four attachments is not the question the reader needs answered — what those
   * strings say is what ELSE goes, and they are the only place the product says
   * it. The Blade page passed them; the React screen asked a shorter question
   * about a wider act.
   */
  const purge = (key: number): void =>
    confirmThen({
      title: t('trash_confirm_purge'),
      confirm: t('trash_purge_go'),
      danger: true,
      costs: [t('trash_purge_cost')],
      icon: 'fa-trash',
      onConfirm: () => act(key < 0 ? `/notes/${-key}/purge` : `/items/${key}/purge`, {}, single(t('trash_purged'))),
    });

  const bulkRestore = (ids: number[]): void => {
    if (ids.length === 0) return;

    const { taskIds, noteIds } = splitKeys(ids);

    act('/trash/bulk', { task_ids: taskIds, note_ids: noteIds, kinds: KINDS, action: 'restore' }, tallied);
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

        act('/trash/bulk', { task_ids: taskIds, note_ids: noteIds, kinds: KINDS, action: 'purge' }, tallied);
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
      onConfirm: () =>
        act('/trash/empty', space === null ? { kinds: KINDS } : { space_id: space.id, kinds: KINDS }, tallied),
    });

  // ⚠️ A FULL NAVIGATION, NOT `router.get`. See the file's own docblock: the
  // form this replaces was never an Inertia visit either.
  const searchAction = space === null ? '/trash' : `/${space.id}`;
  const clearHref = space === null ? '/trash' : `/${space.id}?view=trash`;

  const onSearch = (draft: string): void => {
    const query = new URLSearchParams();

    if (space !== null) query.set('view', 'trash');
    if (draft !== '') query.set('q', draft);
    if (kind !== 'all') query.set('kind', kind);

    const search = query.toString();

    window.location.href = search === '' ? searchAction : `${searchAction}?${search}`;
  };

  const onClearSearch = (): void => {
    window.location.href = kind === 'all' ? clearHref : `${clearHref}${clearHref.includes('?') ? '&' : '?'}kind=${kind}`;
  };

  const countWord =
    term !== null
      ? 'trash_match_count'
      : kind === 'note'
        ? 'trash_note_count'
        : kind === 'task' || !items.some((item) => item.kind === 'note')
          ? 'task_count_bare'
          : 'trash_item_count';

  const viewItems: TrashViewItem[] = items.map((item) => {
    const left = remainingFor(item, t);

    return {
      id: rowKey(item),
      title: item.title,
      spaceName: item.space_name,
      subtasks: item.subtask_count > 0 ? t('trash_subtasks', { count: item.subtask_count }) : undefined,
      deletedBy: item.deleted_by_you
        ? t('trash_deleted_by_you')
        : item.deleted_by === null
          ? undefined
          : t('trash_deleted_by', { name: item.deleted_by }),
      remaining: left.text,
      urgent: left.urgent,
      actionable: item.viewer_can_restore,
      selectLabel: t('trash_select_row', { title: item.title }),
      kindLabel: item.kind === 'note' ? t('trash_kind_note') : undefined,
      kindIcon: item.kind === 'note' ? <i className="fas fa-note-sticky" aria-hidden="true" /> : undefined,
      restoreIcon: <i className="fas fa-trash-arrow-up" aria-hidden="true" />,
      purgeIcon: <i className="fas fa-trash-can" aria-hidden="true" />,
    };
  });

  return (
    <>
      <AppBarPage
        title={title}
        chips={
          <>
            {/* ⚠️ THE COUNT IS RENDERED, NOT REWRITTEN. The Blade masthead kept a
                `<strong data-trash-total>` that `trash.js` — and then this
                screen — had to keep in step by hand, because an Inertia visit
                does not re-render Blade. Drawn from the same `items` the list
                is drawn from, it cannot drift. */}
            <span>
              <strong>{items.length}</strong> {tChoice(countWord, items.length)}
            </span>
            <span className="dot app-bar-aside" />
            <span>{t('trash_intro', { days: retentionDays })}</span>
          </>
        }
        actions={
          space !== null || actionable ? (
            <>
              {space !== null && (
                <a className="nl-btn nl-btn-ghost nl-btn-sm" href={space.path}>
                  <i className="fas fa-arrow-left" />
                  {space.name}
                </a>
              )}

              {/* ⚠️ IT STANDS DOWN WHILE A SEARCH IS ON. The endpoint empties the
                  BIN — it takes a space id and nothing else — so over three rows
                  narrowed out of forty this would hard-delete the thirty-seven
                  the reader cannot see, with no undo of any kind. */}
              {actionable && term === null && (
                <button
                  className="nl-btn nl-btn-ghost nl-btn-sm tasks-trash-danger"
                  type="button"
                  id="tasks-trash-empty"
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
            onChange: pickKind,
            labels: { all: t('trash_filter_all'), task: t('trash_filter_tasks'), note: t('trash_filter_notes') },
          }}
          items={viewItems}
          term={term}
          maxSearch={maxSearch}
          selected={selected}
          onToggle={toggle}
          onSelectAll={() => setSelected(new Set(selectable))}
          onClearSelection={() => setSelected(new Set())}
          onSearch={onSearch}
          onClearSearch={onClearSearch}
          onRestore={restore}
          onPurge={purge}
          onBulkRestore={bulkRestore}
          onBulkPurge={bulkPurge}
          searchPlaceholder={t('trash_search')}
          searchLabel={t('search')}
          dismissLabel={t('search_clear')}
          dismissIcon={<i className="fas fa-xmark" aria-hidden="true" />}
          emptyMessage={t('trash_empty')}
          emptyHint={t('trash_intro', { days: retentionDays })}
          emptyIcon={<i className="fas fa-trash-can" aria-hidden="true" />}
          noResultsMessage={term === null ? undefined : t('trash_no_results', { term })}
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
