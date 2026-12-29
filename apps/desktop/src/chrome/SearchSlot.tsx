import { navigationSpaces, type NavigationSpace } from '@piju/core/view/spaceNavigation';
import { paletteRows, type PaletteAction, type PaletteRow } from '@piju/core/view/palette';
import { openQuickAdd } from '@piju/ui/components/app/quickAdd/quickAddState';
import { useEffect, useRef, useState } from 'react';
import type { Db } from '@piju/core/store/db';
import { facets, MAX_RESULTS, search as searchTasks, UNASSIGNED, type Facets, type Filters } from '@piju/core/view/search';
import { searchFiles, searchNotes } from '@piju/core/view/searchContent';
import { SearchOverlay } from '@piju/ui/components/app/search/SearchOverlay';
import type { SearchAnswerState, SearchFacet, SearchFacetRow, SearchResultRow } from '@piju/ui/components/app/search/searchSpec';
import { searchChrome } from '@piju/ui/generated/search';
import { desktopLocale, workLabels } from '../screens/workLabels';
import type { SearchFind } from '../views/Search';
import { useRowMenus } from '../views/RowMenus';
import type { Card } from '@piju/core/view/cards';
import { t } from '../../../../resources/js/lang/store.js';
import type { SearchRouteFilters } from '../screens/localProjection';
import { useRegion } from '../region';

/** A row this modal draws, carrying the identity `onOpenRow` needs — never
 * on the wire, since local search has no server to send it over. See this
 * file's own docblock for why it rides on the object instead of a lookup. */
type LocalRow = SearchResultRow & { tenantId: number; spaceId?: number; taskId?: number; card?: Card };

/** `fas fa-*` glyphs, Font Awesome throughout (L15) — same `<i>` pattern
 * `QuickAddSlot.tsx`'s own `icon` and `Rail.tsx`'s use, matching the web
 * overlay's own glyphs pixel for pixel rather than `Mine.tsx`'s older emoji
 * stand-ins. */
const icon = (glyph: string) => <i className={glyph} aria-hidden="true" />;

const EMPTY_ANSWER = { state: 'idle' as SearchAnswerState, results: [] as LocalRow[], counts: null as Record<string, number> | null, capped: false, answeredTerm: '' };

const TEST_ID = 'search-slot-overlay';
const FOCUSABLE = 'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])';

export interface SearchSlotSource {
  db: Db;
  today: string;
  onOpenSpace?(space: { tenantId: number; spaceId: number }): void;
  /**
   * What the palette's other rows do here — the route changes `DesktopWork`
   * owns. "New task" needs none (the quick-add engine is global); a row with no
   * entry is not offered.
   */
  go?: Partial<Record<Exclude<PaletteAction, 'new-task'>, () => void>>;
  onOpenTask(task: { tenantId: number; taskId: number }): void;
  onOpenNote(note: { tenantId: number; spaceId: number; id: number }): void;
  /** Opens the page carrying this state — "one route state" with the page (S1/S2's plan). */
  onAdvanced(state: { query: string; find: SearchFind } & SearchRouteFilters): void;
  /**
   * A sync pull or this device's own write landing, the same signal
   * `DesktopWork.tsx` already threads into `QuickAddSlot`'s own port
   * (`quickAddPort.ts`'s `revision`) — threaded into this slot's `search`
   * object the same way (`DesktopWork.tsx`'s own `search` literal). Read
   * only as a dependency below, never displayed.
   */
  revision?: number;
}

/**
 * The search modal's HOST — `SearchOverlay` (Tier A) fed by a LOCAL query
 * over the desktop's own SQLite, no `/search/*` endpoint involved (the plan's
 * own decision: local-only). Same shape as `QuickAddSlot.tsx`'s host half;
 * the store `searchOverlayStore.ts` keeps on the web lives here instead, as
 * plain component state — this component is always mounted by `Shell.tsx`
 * (it renders `null` while closed rather than being left out of the tree), so
 * the term, the kinds and the pickers survive a close exactly as the web's
 * module-scope store does.
 */
export function SearchSlot({ open, onClose, source }: { open: boolean; onClose(): void; source?: SearchSlotSource }) {
  const region = useRegion();
  const [term, setTerm] = useState('');
  const [kinds, setKinds] = useState<string[]>(['task', 'note', 'file']);
  const [assignee, setAssignee] = useState<string | null>(null);
  const [space, setSpace] = useState<string | null>(null);
  const [picking, setPicking] = useState<SearchFacet | null>(null);
  const [pickTerm, setPickTerm] = useState('');
  const [offered, setOffered] = useState<Facets>({ spaces: [], labels: [], people: [] });
  const [directory, setDirectory] = useState<NavigationSpace[]>([]);
  const [answer, setAnswer] = useState(EMPTY_ANSWER);
  const seq = useRef(0);
  const rowMenus = useRowMenus();

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<Element | null>(null);
  /** Which picker the last render had, so a close can hand the caret back — `SearchOverlayHost.tsx`'s own `wasPicking`. */
  const wasPicking = useRef<string | null>(null);

  // ⚠️ ESCAPE INSIDE AN OPEN PICKER CLOSES THE PICKER ONLY (M8) —
  // `SearchOverlayHost.tsx`'s own "two registrations, one order" note: a
  // picker up means "put the results back", not "throw away the search".
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (picking !== null) { setPicking(null); return; }
      onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, picking]);

  // The opener, captured before anything below moves focus — `SearchOverlayHost.tsx`'s own `openerRef`.
  useEffect(() => {
    if (!open) return;
    openerRef.current = document.activeElement;
  }, [open]);

  // Focus back where the reader left it, on close.
  useEffect(() => {
    if (!open) return;
    return () => {
      if (openerRef.current instanceof HTMLElement) openerRef.current.focus();
    };
  }, [open]);

  // The caret into the term on open, with what is already there selected —
  // `SearchOverlayHost.tsx`'s own effect.
  useEffect(() => {
    if (!open) return;
    const field = overlayRef.current?.querySelector<HTMLInputElement>(`[data-testid="${TEST_ID}-term"]`);
    field?.focus();
    field?.select();
  }, [open]);

  // Into a picker's own field when one opens, and back to the term when it
  // closes — never on the way out of the dialog.
  useEffect(() => {
    if (!open) { wasPicking.current = null; return; }
    const box = overlayRef.current;
    if (picking !== null) {
      box?.querySelector<HTMLInputElement>(`[data-testid="${TEST_ID}-pick-filter"]`)?.focus();
    } else if (wasPicking.current !== null) {
      box?.querySelector<HTMLInputElement>(`[data-testid="${TEST_ID}-term"]`)?.focus();
    }
    wasPicking.current = picking;
  }, [open, picking]);

  // Tab stays inside the box.
  useEffect(() => {
    if (!open) return;
    const box = overlayRef.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || box === null) return;
      const focusable = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // Facets: fetched fresh every open, same as the web asks `/search/facets`
  // again each time — this device's directory can have changed since.
  //
  // ⚠️ KEYED ON `source.db`/`source.revision`, NOT ON `source` ITSELF (L17).
  // `DesktopWork.tsx` hands this host a fresh object literal on every one of
  // its own renders (its own `search: SearchSlotSource = {...}`, no
  // `useMemo`), so a dependency on the object would re-run this on every
  // unrelated keystroke elsewhere in the app while the modal sits open. `db`
  // is the same instance for the life of a session; `revision` is the signal
  // that is actually supposed to retrigger this (see `SearchSlotSource`'s own
  // docblock — threaded through from `DesktopWork.tsx`'s own `search` object).
  useEffect(() => {
    if (!open || !source) return;
    let active = true;
    void facets(source.db, null).then(result => { if (active) setOffered(result); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, source?.db, source?.revision]);

  // ⚠️ A person narrows to tasks only, same as the pills' own `dead` state
  // (`SearchOverlay.tsx`'s `personHeld`) — nothing here re-derives that rule
  // a second time, it just stops asking notes/files for rows while it holds.
  const activeKinds = assignee !== null ? ['task'] : kinds;

  useEffect(() => {
    if (!open || !source) { setAnswer(EMPTY_ANSWER); return; }
    const my = seq.current += 1;
    // Read with every query, as the space results were: a rename lands between keystrokes.
    void navigationSpaces(source.db).then(result => { if (seq.current === my) setDirectory(result); });
    const me = offered.people.find(one => one.isMe)?.id ?? null;
    const assigneeId = assignee === null ? null : assignee === 'me' ? me : assignee === 'none' ? UNASSIGNED : Number(assignee);
    const spaceId = space === null ? null : Number(space);
    const filters: Filters = { spaceId, assigneeId };

    void Promise.all(activeKinds.map(async (kind): Promise<{ kind: string; results: LocalRow[]; capped: boolean; waiting: boolean }> => {
      if (kind === 'task') {
        const found = await searchTasks(source.db, term, source.today, filters, region.clock);
        return {
          kind, capped: found.capped, waiting: found.waiting,
          results: found.results.map((card): LocalRow => ({
            kind: 'task', id: card.id, tenantId: card.tenantId, title: card.title,
            space: card.spaceName ?? '', workspace: card.workspaceName, done: card.done,
            url: '', canEdit: true, taskType: card.type, card,
          })),
        };
      }
      if (kind === 'note') {
        const found = await searchNotes(source.db, term, spaceId);
        return {
          kind, capped: found.capped, waiting: found.waiting,
          results: found.results.map((note): LocalRow => ({
            kind: 'note', id: note.id, tenantId: note.tenantId, spaceId: note.spaceId, title: note.title,
            space: note.spaceName ?? '', workspace: note.workspaceName, done: false, url: '',
          })),
        };
      }
      const found = await searchFiles(source.db, term, source.today, filters);
      return {
        kind, capped: found.capped, waiting: found.waiting,
        results: found.results.map((file): LocalRow => ({
          kind: 'file', id: file.id, tenantId: file.card.tenantId, taskId: file.card.id, title: file.name,
          space: file.card.spaceName ?? '', workspace: file.card.workspaceName, done: file.card.done, url: '',
        })),
      };
    })).then(parts => {
      if (seq.current !== my) return; // a newer query landed first
      const results = parts.flatMap(part => part.results);
      const waiting = parts.every(part => part.waiting);
      const capped = parts.some(part => part.capped);
      const counts: Record<string, number> = {};
      for (const part of parts) counts[part.kind] = part.results.length;
      setAnswer({
        answeredTerm: term,
        results,
        counts,
        capped,
        state: waiting ? 'idle' : results.length === 0 ? 'empty' : capped ? 'capped' : 'results',
      });
    });
    // `activeKinds` is derived from `kinds`/`assignee` each render — listing
    // both is what actually varies it. `source` itself is deliberately NOT a
    // dependency — see the facets effect above (L17); `source?.db`/
    // `source?.today`/`source?.revision` are the stable pieces this actually
    // needs to re-run on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, source?.db, source?.today, source?.revision, term, kinds, assignee, space, offered, region.clock]);

  // ⚠️ NO `source` IS A VALID STATE, deliberately — same contract
  // `QuickAddSlot.tsx`'s own docblock states: `Shell.test.tsx` renders this
  // with none and still expects the dialog wrapper (role, name, Escape) to
  // work. The query engine is only drawn once wired.
  if (!open) return null;

  const words = searchChrome[desktopLocale()]?.labels ?? searchChrome.en.labels;
  const maxLength = searchChrome[desktopLocale()]?.maxLength ?? searchChrome.en.maxLength;
  const people: readonly SearchFacetRow[] = offered.people.map(one => ({ id: one.id, name: one.name, initials: one.initials }));
  const spaces: readonly SearchFacetRow[] = offered.spaces.map(one => ({ id: one.spaceId, name: one.name, workspace: one.workspaceName }));

  // ⚠️ EVERY KIND CLOSES THE MODAL (H3) — a note or a file used to leave it
  // open behind whatever it navigated to, the one branch that fell through
  // without the task branch's own `onClose()` two lines down.
  const onOpenRow = (row: SearchResultRow) => {
    if (!source) return;
    const local = row as LocalRow;
    if (local.kind === 'note') { source.onOpenNote({ tenantId: local.tenantId, spaceId: local.spaceId ?? 0, id: local.id }); onClose(); return; }
    if (local.kind === 'file') { source.onOpenTask({ tenantId: local.tenantId, taskId: local.taskId ?? local.id }); onClose(); return; }
    source.onOpenTask({ tenantId: local.tenantId, taskId: local.id });
    onClose();
  };

  // The palette over the results. A space is a row here (any length of term,
  // ahead of the results), so the results do not name spaces a second time.
  const reachable: PaletteAction[] = [
    'new-task', ...(Object.keys(source?.go ?? {}) as Array<Exclude<PaletteAction, 'new-task'>>),
  ];
  const commands = paletteRows(term, space === null && assignee === null && source?.onOpenSpace ? directory : [], words, reachable);
  const onCommand = (row: PaletteRow) => {
    if (!source) return;
    onClose();
    if (row.space) source.onOpenSpace?.({ tenantId: row.space.tenantId, spaceId: row.space.id });
    // After the box's own close has handed focus back.
    else if (row.action === 'new-task') setTimeout(() => { openQuickAdd(); }, 0);
    else if (row.action) source.go?.[row.action]?.();
  };

  const onAdvanced = () => {
    if (!source) return;
    // "One route state": the modal's own query, assignee and space carry
    // straight over — `labelId`/`taskType`/`done` are the page's own, and
    // start unset. First active kind wins the page's single tab, defaulting
    // to tasks as the page itself always has.
    const find: SearchFind = kinds.includes('task') || kinds.length === 0 ? 'tasks' : kinds.includes('note') ? 'notes' : 'files';
    source.onAdvanced({
      query: term, find,
      spaceId: space === null ? null : Number(space),
      assigneeId: assignee === null ? null : assignee === 'me' ? (offered.people.find(one => one.isMe)?.id ?? null) : assignee === 'none' ? UNASSIGNED : Number(assignee),
    });
    onClose();
  };

  return (
    <div
      ref={backdropRef}
      className="app-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={words.search}
      data-testid="search-slot"
      // The backdrop press (H4) — same `mousedown`-on-self check
      // `QuickAddSlot.tsx`'s own backdrop and `ConfirmDialogHost.tsx` use.
      onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="app-modal" ref={overlayRef} data-testid={TEST_ID}>
        {source && <SearchOverlay
          labels={words}
          maxLength={maxLength}
          term={term}
          answeredTerm={answer.answeredTerm}
          kinds={kinds}
          assignee={assignee}
          space={space}
          people={people}
          spaces={spaces}
          picking={picking}
          pickTerm={pickTerm}
          state={answer.state}
          results={answer.results}
          counts={answer.counts}
          limit={MAX_RESULTS}
          advancedHref=""
          binHref={null}
          resultKindLabels={{ space: words.space, note: workLabels().searchResultKindNote, file: workLabels().searchResultKindFile }}
          rowMenuLabels={rowMenus ? { ...(rowMenus.writes ? { task: t('row_menu') } : {}), note: t('row_menu') } : {}}
          icon={icon}
          onTermChange={setTerm}
          onSubmit={onAdvanced}
          onToggleKind={kind => setKinds(was => (was.includes(kind) ? was.filter(one => one !== kind) : [...was, kind]))}
          onPickerToggle={facet => { setPicking(was => (was === facet ? null : facet)); setPickTerm(''); }}
          onPickerClose={() => setPicking(null)}
          onPickTermChange={setPickTerm}
          onPick={value => {
            if (picking === 'assignee') setAssignee(value);
            else if (picking === 'space') setSpace(value);
            setPicking(null);
          }}
          onClose={onClose}
          onRowMenu={row => {
            const local = row as LocalRow;
            // By the row's place in the list — the same object came back — since a
            // task and a note, or two workspaces, can share an id.
            const at = answer.results.indexOf(local);
            const dots = overlayRef.current?.querySelector(`[data-testid="${TEST_ID}-results"]`)?.children[at]
              ?.querySelector('[data-row-menu], [data-note-menu-open]') ?? null;
            // Open lands elsewhere, so the modal closes — the row's own press does (`onOpenRow`).
            // `pinned: false` is inert here — no `offers.pin` is passed, so the row's actual pin state never reaches the menu.
            if (local.kind === 'note') rowMenus?.note({ tenantId: local.tenantId, spaceId: local.spaceId ?? 0, id: local.id, folderId: null, pinned: false }, dots, { postit: true }, onClose);
            else if (local.card) rowMenus?.task(local.card, dots, onClose);
          }}
          onOpenRow={onOpenRow}
          onAdvanced={onAdvanced}
          commands={commands}
          onCommand={onCommand}
          testID={TEST_ID}
        />}
      </div>
    </div>
  );
}
