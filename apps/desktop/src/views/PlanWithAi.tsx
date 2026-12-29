/** The shared Plan with AI view over desktop's local boards and queued creates. */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Db } from '@piju/core/store/db';
import { createTask } from '@piju/core/actions/write';
import { systemRandomBytes } from '@piju/core/wire/batch';
import { PLAN_FILE_MAX_BYTES, type PlanAnswer } from '@piju/core/wire/online';
import { localQuickAddPort } from '@piju/ui/components/app/quickAdd/localPort';
import { PlanWithAiModal, type PlanBoard, type PlanTaskProposal, type PlanSection, type PlanLabel } from '@piju/ui/components/app/plan/PlanWithAiModal';
import { taskDetailLabels, taskDetailT } from '@piju/ui/task-detail-labels';
import { t } from '../../../../resources/js/lang/store.js';
import { desktopLocale } from '../screens/workLabels';
import { filePickable, pickAttachmentFile, type DesktopPickable } from '../platform/attachments';

const icon = (glyph: string) => <i className={glyph} aria-hidden="true" />;
const fileTooBig = (name: string) => taskDetailT(desktopLocale())('ai_extract_file_too_big',
  { name, size: PLAN_FILE_MAX_BYTES / (1024 * 1024) });
type DesktopBoard = PlanBoard & { spaceId: number };

export function PlanWithAi({ db, online, extract, spaceId: asked, tenantId, seed, onClose, onChanged }: {
  db: Db; online: boolean; spaceId?: number; tenantId?: number; onClose(): void; onChanged(): void;
  /** Material to start from and its board — a note's "Make tasks" (D6 of the notes bigger-items plan). */
  seed?: { text: string; spaceId: number };
  extract?(tenantId: number, spaceId: number, material: string, file?: DesktopPickable): Promise<{ ok: boolean; body: PlanAnswer }>;
}) {
  const [boards, setBoards] = useState<DesktopBoard[]>([]);
  const [boardId, setBoardId] = useState<number | null>(null);
  const [preferred, setPreferred] = useState<number | null>(null);
  const spaceId = seed?.spaceId ?? asked;
  const [material, setMaterial] = useState(seed?.text ?? '');
  const [file, setFile] = useState<DesktopPickable | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [tasks, setTasks] = useState<PlanTaskProposal[]>([]);
  const [sections, setSections] = useState<PlanSection[]>([]);
  const [labels, setLabels] = useState<PlanLabel[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const selectedRef = useRef(boardId);
  selectedRef.current = boardId;
  const busyRef = useRef(false);

  useEffect(() => {
    let alive = true;
    const port = localQuickAddPort({ db, random: systemRandomBytes, openTask: () => {}, changed: () => {},
      locale: desktopLocale, pageBoard: () => null });
    void port.loadBoards().then(async data => {
      const personalId = data.personal.id === null ? null : Number(data.personal.id);
      const personalRows = personalId === null ? [] : await db.all<{ tenant_id: number }>('select tenant_id from spaces where id = ?', [personalId]);
      if (!alive) return;
      const personalTenant = personalRows.find(row => Number(row.tenant_id) === Number(data.preferred)) ?? (personalRows.length === 1 ? personalRows[0] : null);
      const personal = personalId !== null && personalTenant
        ? [{ id: personalId, name: String(data.personal.name), workspace: null, tenantId: Number(personalTenant.tenant_id), preferred: true }]
        : [];
      const list: DesktopBoard[] = [...personal, ...(data.boards ?? []).map(board => ({ id: Number(board.id), name: String(board.name),
        workspace: board.workspace ? String(board.workspace) : null, tenantId: Number(board.tenant_id), preferred: false }))]
        .map((board, index) => ({ ...board, spaceId: board.id, id: index + 1 }));
      setBoards(list); setPreferred(Number(data.preferred ?? 0) || null);
      setBoardId(list.find(board => board.spaceId === spaceId && (tenantId === undefined || board.tenantId === tenantId))?.id ?? list[0]?.id ?? null);
      if (list.length === 0) setStatus(t('ai_extract_no_boards'));
    }).catch(() => { if (alive) setStatus(t('ai_extract_failed')); });
    return () => { alive = false; };
  }, [db, spaceId, tenantId]);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [onClose]);

  const chooseBoard = (id: number) => {
    if (id === boardId) return;
    if (reviewing && tasks.length > 0 && !window.confirm(`${t('ai_extract_board_change_title')}\n\n${t('ai_extract_board_change_body')}`)) return;
    setBoardId(id); setTasks([]); setSections([]); setLabels([]); setReviewing(false); setStatus('');
  };
  const holdFile = (picked: DesktopPickable | null) => {
    if (!picked) return;
    if ((picked.size ?? picked.bytes.length) > PLAN_FILE_MAX_BYTES) {
      setStatus(fileTooBig(picked.name));
      return;
    }
    setFile(picked); setStatus('');
  };
  const browse = () => { void pickAttachmentFile().then(holdFile).catch(() => setStatus(t('ai_extract_failed'))); };
  const drop = (event: React.DragEvent) => {
    event.preventDefault();
    const picked = event.dataTransfer.files[0];
    if (!picked) return;
    if (picked.size > PLAN_FILE_MAX_BYTES) {
      setStatus(fileTooBig(picked.name));
      return;
    }
    void filePickable(picked).then(holdFile).catch(() => setStatus(t('ai_extract_failed')));
  };
  const ask = () => {
    if (busy || !online || !extract || boardId === null) return;
    const asked = boards.find(board => board.id === boardId);
    if (!asked?.tenantId) return;
    setBusy(true); setStatus(t('ai_extract_waiting'));
    void extract(asked.tenantId, asked.spaceId, material, file ?? undefined).then(({ ok, body }) => {
      if (Number(body.space_id ?? asked.spaceId) !== asked.spaceId || selectedRef.current !== asked.id) { setStatus(''); return; }
      if (!ok) { setStatus(body.message || t('ai_extract_failed')); return; }
      setSections(body.sections ?? []); setLabels(body.labels ?? []);
      setTasks((body.tasks ?? []).map(task => ({ ...task, priority: task.priority ?? '', section_id: task.section_id ?? null,
        label_ids: task.label_ids ?? [], keep: true })));
      setReviewing(true); setStatus('');
    }).catch(() => setStatus(taskDetailLabels(desktopLocale()).needsConnection))
      .finally(() => setBusy(false));
  };
  const accept = async () => {
    if (busyRef.current || boardId === null) return;
    busyRef.current = true;
    try {
      const board = boards.find(one => one.id === boardId);
      if (!board?.tenantId) { setStatus(t('save_failed')); return; }
      const kept = tasks.filter(task => task.keep && task.title.trim() !== '');
      if (kept.length === 0) { setStatus(t('ai_extract_none_kept')); return; }
      setBusy(true);
      const made: PlanTaskProposal[] = [];
      for (const task of kept) {
        try {
          await createTask(db, board.tenantId, { spaceId: board.spaceId, title: task.title.trim(), parsed: true,
            description: task.description?.trim() || null, due_date: task.due_date || null,
            due_time: null, duration_minutes: null, priority: task.priority || null,
            sectionId: task.section_id ?? null, label_ids: task.label_ids ?? [] }, Date.now(), systemRandomBytes);
          made.push(task);
        } catch { /* Keep this proposal for another attempt. */ }
      }
      setBusy(false);
      setTasks(was => was.filter(task => !made.includes(task)));
      if (made.length > 0) onChanged();
      if (made.length === 0) setStatus(t('ai_extract_failed'));
      else if (made.length < kept.length) setStatus(t('ai_extract_partly', { added: made.length, count: kept.length }));
      else onClose();
    } finally { busyRef.current = false; }
  };
  const words = {
    title: t('ai_extract_title'), intro: t('ai_extract_intro'), boardLabel: t('ai_extract_board_label'),
    searchSpaces: t('spaces_search_placeholder'), notesLabel: t('ai_extract_material_label'),
    notesPlaceholder: t('ai_extract_material_placeholder'), documentsLabel: t('ai_extract_files_label'),
    dropDocuments: t('ai_extract_files_drop'), chooseFiles: t('ai_extract_files_add'), filesHint: t('ai_extract_files_hint'),
    close: t('close'), findTasks: t('ai_extract_go'), reading: t('ai_extract_waiting'), reviewNote: t('ai_extract_note'),
    changeMaterial: t('ai_extract_back'), addTasks: t('ai_extract_accept'), addTasksCount: t('ai_extract_accept_count'),
    addOneTask: t('ai_extract_accept_one'), titleField: t('ai_extract_field_title'),
    descriptionField: t('ai_extract_field_description'), dueField: t('ai_extract_field_due'),
    priorityField: t('ai_extract_field_priority'), sectionField: t('ai_extract_field_section'),
    labelsField: t('ai_extract_field_labels'), none: t('ai_extract_none'), priorityLow: t('priority_low'),
    priorityMedium: t('priority_medium'), priorityHigh: t('priority_high'), priorityUrgent: t('priority_urgent'),
  };
  return createPortal(<div className="desktop-plan-review-overlay" onClick={onClose}>
    <div className="desktop-plan-ai" role="dialog" aria-modal="true" aria-label={words.title}
      onClick={event => event.stopPropagation()} onDragOver={event => event.preventDefault()} onDrop={drop}>
      <PlanWithAiModal isReviewing={reviewing} busy={busy} extractDisabled={!online || !extract} maxFiles={1}
        statusMessage={status || ((!online || !extract) && !reviewing ? taskDetailLabels(desktopLocale()).needsConnection : '')}
        boards={boards} selectedBoardId={boardId} preferredWorkspaceId={preferred} onSelectBoard={chooseBoard}
        materialText={material} onChangeMaterialText={setMaterial}
        files={file ? [{ name: file.name, size: file.size ?? file.bytes.length }] as File[] : []}
        onTriggerBrowse={browse} onRemoveFile={() => setFile(null)} tasks={tasks}
        onChangeTask={(index, patch) => setTasks(was => was.map((task, i) => i === index ? { ...task, ...patch } : task))}
        sections={sections} labels={labels} onExtract={ask} onAccept={() => void accept()}
        onBack={() => { setReviewing(false); setStatus(''); }} onClose={onClose} labelsText={words} icon={icon} />
    </div>
  </div>, document.body);
}
