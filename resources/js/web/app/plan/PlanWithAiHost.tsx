/**
 * PlanWithAiHost — Tier B web container for the "Plan with AI" modal.
 *
 * Owns:
 * - DOM portal to `document.body` (or `#piju-plan-with-ai-root` on Blade)
 * - Backdrop, overlay, focus trapping, ESC key listener, body scroll lock
 * - Open/close motion matching UIkit's `.uk-modal` (backdrop opacity .15s,
 *   dialog opacity+translateY .3s) — quick add and search still use that path
 * - Drag-and-drop handling over the dialog container and hidden file input
 * - Network transport, EVERY CALL THROUGH `resources/js/web/write.ts` — never a
 *   bare `fetch`, never Inertia's own `router`/`useForm`
 *   (`Tests\Feature\WorkSurfacesWriteWithFetchTest`, and §3.5 of
 *   dev-docs/2026-09-06-pijuapp-work-surfaces.md for why):
 *     `read()`   GET /quick-add/boards (filtered, workspace grouped, collision hinted)
 *     `upload()` POST /plan/extract (FormData multipart upload)
 *     `post()`   POST /spaces/{id}/items (sequential task creation with idempotency tokens)
 * - Event dispatching (`tasks:task-created` per task) and toasts via `flash()`
 * - Confirmation dialogs via `confirmThen()` for board switches
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import {
  PlanWithAiModal,
  type PlanBoard,
  type PlanLabel,
  type PlanSection,
  type PlanTaskProposal,
  type PlanWithAiLabels,
} from '@piju/ui/components/app/plan/PlanWithAiModal';
import { OVERLAY_ATTR, releaseInert, sweepInert } from '../../chrome/overlayInert';
import { confirmThen, flash } from '../../seams';
import { t } from '../../t';
import { post, read, upload } from '../../write';
import { closePlanWithAi, openPlanWithAi, usePlanWithAiOpen } from './usePlanWithAiOpen';

/** Longest of a CSS `transition-duration` list, in ms. `0` when none / jsdom. */
function longestTransitionMs(el: Element | null): number {
  if (!el || typeof getComputedStyle !== 'function') return 0;
  return Math.max(
    0,
    ...String(getComputedStyle(el).transitionDuration)
      .split(',')
      .map((part) => {
        const trimmed = part.trim();
        const value = parseFloat(trimmed);
        if (!value) return 0;
        return trimmed.includes('ms') ? value : value * 1000;
      }),
  );
}

interface QuickAddBoardRaw {
  id: number | string | null;
  name: string;
  workspace?: string | null;
  tenant_id?: number | string | null;
  default?: boolean;
}

interface QuickAddBoardsResponse {
  personals?: QuickAddBoardRaw[];
  boards?: QuickAddBoardRaw[];
  preferred?: number | string | null;
}

interface ExtractResponse {
  success?: boolean;
  message?: string;
  space_id?: number;
  sections?: PlanSection[];
  labels?: PlanLabel[];
  tasks?: Array<{
    title: string;
    description?: string;
    due_date?: string;
    priority?: 'low' | 'medium' | 'high' | 'urgent';
    section_id?: number | null;
    label_ids?: number[];
  }>;
}

function newToken(): string {
  if (typeof window !== 'undefined' && window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }
  return 'ai-' + String(Date.now()) + '-' + Math.random().toString(36).slice(2, 12);
}

export function PlanWithAiHost(): React.ReactElement | null {
  const openState = usePlanWithAiOpen();
  const isOpen = openState.open;

  // Keep the portal mounted through the exit transition; `opened` drives `.is-open`.
  const [mounted, setMounted] = useState(false);
  const [opened, setOpened] = useState(false);

  // Local state
  const [boards, setBoards] = useState<PlanBoard[]>([]);
  const [selectedBoardId, setSelectedBoardId] = useState<number | null>(null);
  // ⚠️ THE BOARD ON SCREEN WHEN AN ANSWER LANDS. `handleExtract`'s callback
  // closes over the id it was pressed with, so comparing to that is comparing
  // a value to itself; the stale-answer guard below reads this instead.
  const boardRef = useRef<number | null>(null);
  boardRef.current = selectedBoardId;
  const [preferredWorkspaceId, setPreferredWorkspaceId] = useState<number | null>(null);

  const [materialText, setMaterialText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);

  const [isReviewing, setIsReviewing] = useState(false);
  const [tasks, setTasks] = useState<PlanTaskProposal[]>([]);
  const [sections, setSections] = useState<PlanSection[]>([]);
  const [labels, setLabels] = useState<PlanLabel[]>([]);

  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);

  // Translations
  const labelsText: PlanWithAiLabels = useMemo(
    () => ({
      title: t('ai_extract_title'),
      intro: t('ai_extract_intro'),
      boardLabel: t('ai_extract_board_label'),
      searchSpaces: t('spaces_search_placeholder'),
      notesLabel: t('ai_extract_material_label'),
      notesPlaceholder: t('ai_extract_material_placeholder'),
      documentsLabel: t('ai_extract_files_label'),
      dropDocuments: t('ai_extract_files_drop'),
      chooseFiles: t('ai_extract_files_add'),
      filesHint: t('ai_extract_files_hint'),
      close: t('close'),
      findTasks: t('ai_extract_go'),
      reading: t('ai_extract_waiting'),
      reviewNote: t('ai_extract_note'),
      changeMaterial: t('ai_extract_back'),
      addTasks: t('ai_extract_accept'),
      addTasksCount: t('ai_extract_accept_count'),
      addOneTask: t('ai_extract_accept_one'),
      titleField: t('ai_extract_field_title'),
      descriptionField: t('ai_extract_field_description'),
      dueField: t('ai_extract_field_due'),
      priorityField: t('ai_extract_field_priority'),
      sectionField: t('ai_extract_field_section'),
      labelsField: t('ai_extract_field_labels'),
      none: t('ai_extract_none'),
      priorityLow: t('priority_low'),
      priorityMedium: t('priority_medium'),
      priorityHigh: t('priority_high'),
      priorityUrgent: t('priority_urgent'),
    }),
    [],
  );

  // Expose window.TasksPlanWithAi and delegated click for [data-plan-ai-open]
  useEffect(() => {
    const globals = window as unknown as {
      TasksPlanWithAi?: {
        open?: (boardId?: number) => void;
        close?: () => void;
      };
    };

    globals.TasksPlanWithAi = globals.TasksPlanWithAi || {};
    globals.TasksPlanWithAi.open = (boardId?: number) => openPlanWithAi(boardId);
    globals.TasksPlanWithAi.close = () => closePlanWithAi();

    function onDocClick(e: MouseEvent): void {
      const target = e.target as HTMLElement | null;
      const opener = target?.closest ? target.closest('[data-plan-ai-open]') : null;
      if (opener) {
        e.preventDefault();
        const boardIdAttr = opener.getAttribute('data-board-id');
        const parsedBoardId = boardIdAttr ? parseInt(boardIdAttr, 10) : undefined;
        openPlanWithAi(Number.isNaN(parsedBoardId) ? undefined : parsedBoardId);
      }
    }

    document.addEventListener('click', onDocClick);
    return () => {
      document.removeEventListener('click', onDocClick);
      if (globals.TasksPlanWithAi) {
        delete globals.TasksPlanWithAi.open;
        delete globals.TasksPlanWithAi.close;
      }
    };
  }, []);

  // Mount for enter; drop `.is-open` for exit (unmount waits on transition).
  useEffect(() => {
    if (isOpen) {
      setMounted(true);
    } else {
      setOpened(false);
    }
  }, [isOpen]);

  // Double rAF so the closed styles paint before `.is-open` — UIkit's own trick.
  useEffect(() => {
    if (!mounted || !isOpen) return;

    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setOpened(true));
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [mounted, isOpen]);

  // After exit motion ends, drop the portal. jsdom reports 0ms → unmount now.
  useEffect(() => {
    if (isOpen || !mounted) return;

    const ms = Math.max(
      longestTransitionMs(backdropRef.current),
      longestTransitionMs(stageRef.current),
      0,
    );
    if (ms === 0) {
      setMounted(false);
      return;
    }

    const timer = window.setTimeout(() => setMounted(false), ms);
    return () => window.clearTimeout(timer);
  }, [isOpen, mounted]);

  // Reset and load boards whenever opened
  useEffect(() => {
    if (!isOpen) return;

    setMaterialText(openState.seed?.text ?? '');
    setFiles([]);
    setIsReviewing(false);
    setTasks([]);
    setSections([]);
    setLabels([]);
    setBusy(false);
    setStatusMessage('');

    let active = true;

    // ⚠️ A READ, AND `read()` IS WHERE A GOVERNED READ GOES — not an exemption
    // from the guard. `web/write.ts`'s own docblock on `read()`: a JSON
    // endpoint answers with no `X-Inertia` header, so Inertia would turn the
    // answer into a full navigation and blank the page over a READ, which is
    // why `WorkSurfacesWriteWithFetchTest` refuses a bare `fetch` under
    // `resources/js/web/app/**` for a GET exactly as it does for a POST.
    //
    // ⚠️ AND IT NOW REFUSES A NON-2xx INSTEAD OF READING ITS BODY AS DATA.
    // `.then(res => res.json())` ignored the status: a 403 from this route
    // parsed cleanly into `{success: false, error: …}`, whose `personals` and
    // `boards` are both absent, so the picker drew an empty list and said
    // "no boards" — a sentence about this reader's permissions, printed as a
    // fact about their account. `SpaceController::quickAddBoards()` answers
    // through `ResolvesTaskAccess::ok()`, so `success: true` rides every real
    // answer and anything else is `refused` here.
    read('/quick-add/boards')
      .then((answer) => {
        if (!active) return;

        if (answer.kind !== 'ok') {
          setStatusMessage(t('ai_extract_failed'));

          return;
        }

        const data = answer.body as unknown as QuickAddBoardsResponse;

        const rawPersonals = (data.personals ?? []).filter(
          (b) => b.id !== null && b.id !== undefined,
        );
        const personalPick =
          rawPersonals.find((b) => b.default) ?? rawPersonals[0] ?? null;
        // ⚠️ ONE "MY TASKS", ABOVE THE WORKSPACES. Leave workspace/tenantId
        // empty so the picker draws it in a nameless group first — the same
        // shape quick-add and the vanilla Plan-with-AI surface use.
        const personals = personalPick
          ? [
              {
                id: Number(personalPick.id),
                name: personalPick.name,
                workspace: null as string | null,
                tenantId: null as number | null,
                preferred: true,
              },
            ]
          : [];

        const list = (data.boards ?? []).map((b) => ({
          id: Number(b.id),
          name: b.name,
          workspace: b.workspace ?? null,
          tenantId: Number(b.tenant_id ?? 0) || null,
          preferred: false,
        }));

        const combined = [...personals, ...list];
        setBoards(combined);

        if (combined.length === 0) {
          setStatusMessage(t('ai_extract_no_boards'));
        }

        const pref = Number(data.preferred ?? 0) || null;
        setPreferredWorkspaceId(pref);

        // Pick initial board
        const pageSpaceId = (window as unknown as { TASKS_SPACE_ID?: number }).TASKS_SPACE_ID;
        let chosen: number | null = null;

        if (openState.initialBoardId !== undefined) {
          chosen = openState.initialBoardId;
        } else if (pageSpaceId !== undefined && combined.some((b) => b.id === Number(pageSpaceId))) {
          chosen = Number(pageSpaceId);
        } else {
          const prefBoard = combined.find((b) => b.preferred);
          chosen = prefBoard ? prefBoard.id : combined[0]?.id ?? null;
        }

        setSelectedBoardId(chosen);
      })
      // ⚠️ NOT THE TRANSPORT'S CATCH ANY MORE, AND IT IS STILL REACHABLE.
      // `read()` never rejects — a throwing `fetch` and a non-JSON body both
      // resolve to `refused`, handled above — so what is left for this to
      // catch is the callback itself: an answer carrying `success: true` and
      // a `boards` that is not an array throws out of `.map()`, and the
      // reader used to be told `ai_extract_failed` rather than watching an
      // unhandled rejection leave the picker on "no boards" forever.
      .catch(() => {
        if (active) {
          setStatusMessage(t('ai_extract_failed'));
        }
      });

    return () => {
      active = false;
    };
  }, [isOpen, openState.initialBoardId, openState.seed]);

  // Lock body scroll and inert the page for the whole mount (incl. exit fade).
  useEffect(() => {
    if (!mounted) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const elementsToRestore = sweepInert(backdropRef.current);

    return () => {
      document.body.style.overflow = originalOverflow;
      releaseInert(elementsToRestore);
    };
  }, [mounted]);

  // ESC key handler
  useEffect(() => {
    if (!isOpen) return;

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closePlanWithAi();
      }
    }

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isOpen]);

  // Drag and drop listeners on backdrop overlay
  const onDragEnter = useCallback((e: React.DragEvent) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  }, []);

  const onDragOver = useCallback((e: React.DragEvent) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
  }, []);

  const onDragLeave = useCallback((e: React.DragEvent) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDragOver(false);

      if (!busy && !isReviewing && e.dataTransfer?.files) {
        const dropped = Array.from(e.dataTransfer.files);
        setFiles((prev) => [...prev, ...dropped]);
        setStatusMessage('');
      }
    },
    [busy, isReviewing],
  );

  // Hidden file input change
  const onFileInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const added = Array.from(e.target.files);
      setFiles((prev) => [...prev, ...added]);
      setStatusMessage('');
    }
    e.target.value = '';
  }, []);

  const handleSelectBoard = useCallback(
    (id: number) => {
      if (id === selectedBoardId) return;

      // If already reviewing, confirm before switching board
      if (isReviewing && tasks.length > 0) {
        confirmThen({
          title: t('ai_extract_board_change_title'),
          body: t('ai_extract_board_change_body'),
          confirm: t('ai_extract_board_change_go'),
          danger: true,
          onConfirm: () => {
            setSelectedBoardId(id);
            setTasks([]);
            setSections([]);
            setLabels([]);
            setIsReviewing(false);
            setStatusMessage('');
          },
        });
        return;
      }

      setSelectedBoardId(id);
    },
    [selectedBoardId, isReviewing, tasks.length],
  );

  const handleExtract = useCallback(() => {
    if (busy || selectedBoardId === null) return;

    const formData = new FormData();
    formData.append('space_id', String(selectedBoardId));
    formData.append('text', materialText);
    files.forEach((file) => {
      formData.append('files[]', file);
    });

    setBusy(true);
    setStatusMessage(t('ai_extract_waiting'));

    const askedBoard = selectedBoardId;

    // ⚠️ `upload()`, THE ONE MULTIPART DOOR IN `web/write.ts`, and the reason
    // it is not `post()`: it sets no `Content-Type` at all, so the browser
    // writes the multipart boundary itself. A hand-set header here produces a
    // body PHP cannot parse — an empty `$_FILES` that reads as "no document
    // was dropped" rather than as an error anybody could act on. It carries
    // the CSRF and `X-Requested-With` headers this call used to compose for
    // itself.
    upload('/plan/extract', formData)
      .then((answer) => {
        // ⚠️ THE BODY IS READ ON A REFUSAL TOO, which is why this is not
        // `answer.kind !== 'ok'` first. The stale-answer guard below is about
        // `space_id`, and `TaskAiController::nothingToPlan()` / `aiError()`
        // both refuse with a 422/429/502 whose body still has to be read for
        // the sentence it carries. `queued` is the one kind with no body:
        // `offline-commands.js` lists no rule for `/plan/extract` — the only
        // paths held without an `X-Offline-Queue` header are
        // `/items/{id}/complete` and `/items/{id}/reopen` — so it cannot
        // happen here, and `{}` falls through to the generic failure if it
        // ever does.
        const said: ExtractResponse =
          answer.kind === 'queued' ? {} : (answer.body as unknown as ExtractResponse);

        if (Number(said.space_id ?? askedBoard) !== Number(boardRef.current)) {
          setStatusMessage('');
          return;
        }

        // ⚠️ `said.message`, NEVER `answer.error`. `write.ts`'s
        // `refusalMessage()` prefers `payload.error`, and on THIS route that
        // key is a machine code — `nothing_found`, `rate_limit`,
        // `files_too_big` — with the human sentence in `message` beside it.
        // Reading the ladder here would put a snake_case token on screen
        // where the reader used to be told what actually happened.
        if (answer.kind !== 'ok') {
          setStatusMessage(said.message || t('ai_extract_failed'));
          return;
        }

        setSections(said.sections ?? []);
        setLabels(said.labels ?? []);
        const taskProposals: PlanTaskProposal[] = (said.tasks ?? []).map((task) => ({
          title: task.title,
          description: task.description,
          due_date: task.due_date,
          priority: task.priority ?? '',
          section_id: task.section_id ?? null,
          label_ids: task.label_ids ?? [],
          keep: true,
          client_token: newToken(),
        }));

        setTasks(taskProposals);
        setIsReviewing(true);
        setStatusMessage('');
      })
      // The callback's own guard, not the transport's — `upload()` resolves a
      // throwing `fetch` and a non-JSON body as `refused`, both handled above.
      // What is left is a `success: true` answer whose `tasks` is not an array.
      .catch(() => {
        setStatusMessage(t('ai_extract_failed'));
      })
      .finally(() => {
        setBusy(false);
      });
  }, [busy, selectedBoardId, materialText, files]);

  const handleChangeTask = useCallback((index: number, patch: Partial<PlanTaskProposal>) => {
    setTasks((prev) => {
      const next = [...prev];
      if (next[index]) {
        next[index] = { ...next[index], ...patch };
      }
      return next;
    });
  }, []);

  const handleAccept = useCallback(() => {
    if (busy || selectedBoardId === null) return;

    const keptTasksWithIndex = tasks
      .map((task, index) => ({ task, index }))
      .filter(({ task }) => task.keep && task.title.trim().length > 0);

    if (keptTasksWithIndex.length === 0) {
      setStatusMessage(t('ai_extract_none_kept'));
      return;
    }

    setBusy(true);
    setStatusMessage('');

    const wanted = keptTasksWithIndex.length;
    const made: number[] = [];
    const successfulIndices: number[] = [];

    keptTasksWithIndex
      .reduce((queue, { task, index }) => {
        return queue.then(() => {
          const payload: Record<string, unknown> = {
            title: task.title.trim(),
            client_token: task.client_token || newToken(),
          };

          if (task.description?.trim()) {
            payload.description = task.description.trim();
          }
          if (task.due_date) {
            payload.due_date = task.due_date;
          }
          if (task.priority) {
            payload.priority = task.priority;
          }
          if (task.section_id) {
            payload.section_id = Number(task.section_id);
          }
          if (task.label_ids && task.label_ids.length > 0) {
            payload.label_ids = task.label_ids;
          }

          // ⚠️ `post()` REPLACES THE THROW-AND-SWALLOW, NOT JUST THE `fetch`.
          // This read `!res.ok || !ans.success` and threw the refusal into a
          // `.catch()` that dropped the message on the floor — the reason the
          // task is left on screen was that nothing could be said about it.
          // `post()` makes the same two checks in one place (`write.ts`'s own
          // "BOTH CHECKS, NOT ONE": a 200 carrying `success: false` is how
          // this product refuses a write the service would not perform), so
          // `kind !== 'ok'` IS that branch — with no exception thrown through
          // a queue every remaining task is waiting on.
          //
          // ⚠️ `queued` COUNTS AS NOT-CREATED, and it cannot happen here.
          // `offline-commands.js`'s `task.create` rule covers
          // `/spaces/{id}/items` but carries `header: OPT_IN`, so the outbox
          // holds it only for a caller sending `X-Offline-Queue` — which this
          // one does not, and `post()` sends no extra header unless asked. If
          // it ever did, there would be no `task_id` to announce and the row
          // belongs on screen rather than counted as added.
          return post(`/spaces/${selectedBoardId}/items`, payload).then((answer) => {
            if (answer.kind !== 'ok') {
              // Task remains in list on screen for retry
              return;
            }

            made.push(Number(answer.body.task_id));
            successfulIndices.push(index);
          });
        });
      }, Promise.resolve())
      .then(() => {
        setBusy(false);

        // Remove successfully created tasks from the list
        if (successfulIndices.length > 0) {
          setTasks((prev) => prev.filter((_, idx) => !successfulIndices.includes(idx)));

          // Announce each task created
          made.forEach((id) => {
            document.dispatchEvent(
              new CustomEvent('tasks:task-created', {
                detail: { id, spaceId: Number(selectedBoardId) },
              }),
            );
          });
        }

        if (made.length === 0) {
          setStatusMessage(t('ai_extract_failed'));
          return;
        }

        if (made.length < wanted) {
          setStatusMessage(t('ai_extract_partly', { added: made.length, count: wanted }));
          return;
        }

        flash(
          made.length === 1
            ? t('ai_extract_added_one')
            : t('ai_extract_added', { count: made.length }),
          'success',
        );
        closePlanWithAi();
      });
  }, [busy, selectedBoardId, tasks]);

  if (!mounted) return null;

  const target =
    document.getElementById('piju-plan-with-ai-root') ?? document.body;

  const renderIcon = (glyph: string): React.ReactNode => (
    <i className={glyph} aria-hidden="true" />
  );

  return createPortal(
    <div
      ref={backdropRef}
      className={`piju-plan-ai-backdrop${opened ? ' is-open' : ''}`}
      // See `settings/Host.tsx` on why the mark is a fence and not only an
      // `inert` exemption.
      //
      // ⚠️ AND IT COMES OFF THE MOMENT THE DIALOG IS ASKED TO CLOSE, NOT WHEN
      // THE PORTAL UNMOUNTS. This is the one host in the product that
      // deliberately outlives its own openness: `mounted` is held true through
      // the exit transition (see the `longestTransitionMs` effect above) so
      // the backdrop can fade, which for the .3s dialog motion is ~300ms of a
      // node that is on its way out. Worn unconditionally, the mark made all
      // six fences answer "a dialog is drawn over the page" for that whole
      // window: Escape-then-`q` swallowed the `q` silently, and a reader who
      // pressed the two quickly got nothing and no reason. `isOpen` is the
      // store's own answer and is false from the first press, which is exactly
      // when the fences should stop seeing this node; `opened` would be one
      // frame late on the way IN, which would be the same defect mirrored.
      // The `inert` sweep and the scroll lock stay keyed on `mounted` — they
      // are about what the pointer may reach while this is still painted, and
      // it is still painted.
      {...{ [OVERLAY_ATTR]: isOpen ? '' : undefined }}
      onClick={(e) => {
        if (e.target === backdropRef.current) {
          closePlanWithAi();
        }
      }}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      data-testid="plan-with-ai-backdrop"
    >
      <input
        type="file"
        ref={fileInputRef}
        multiple
        style={{ display: 'none' }}
        accept=".pdf,.doc,.docx,.txt,.md,.csv,image/*"
        onChange={onFileInputChange}
        data-testid="plan-with-ai-file-input"
      />

      <div ref={stageRef} className="piju-plan-ai-stage">
        <PlanWithAiModal
          isReviewing={isReviewing}
          busy={busy}
          statusMessage={statusMessage}
          isDragOver={isDragOver}
          boards={boards}
          selectedBoardId={selectedBoardId}
          preferredWorkspaceId={preferredWorkspaceId}
          onSelectBoard={handleSelectBoard}
          materialText={materialText}
          onChangeMaterialText={setMaterialText}
          files={files}
          onTriggerBrowse={() => fileInputRef.current?.click()}
          onRemoveFile={(idx) => {
            setFiles((prev) => prev.filter((_, i) => i !== idx));
          }}
          tasks={tasks}
          onChangeTask={handleChangeTask}
          sections={sections}
          labels={labels}
          onExtract={handleExtract}
          onAccept={handleAccept}
          onBack={() => {
            setIsReviewing(false);
            setStatusMessage('');
          }}
          onClose={closePlanWithAi}
          labelsText={labelsText}
          icon={renderIcon}
        />
      </div>
    </div>,
    target,
  );
}
