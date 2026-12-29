/**
 * Plan with AI — the web's own `PlanWithAiModal`, hosted as a screen: notes
 * and one document in, proposals to review, the kept ones added.
 *
 * ⚠️ `web/app/plan/PlanWithAiHost.tsx` IS THE REFERENCE, step for step: the
 * same read of the material (`/api/v1/plan/extract`), the same stale-answer
 * guard on `space_id`, the same ask before a mid-review board switch, the
 * same sentences. The boards are the phone's own quick-add list
 * (`localQuickAddPort().loadBoards()`) — the web's `/quick-add/boards`
 * answered from this store: writable boards, one "My tasks" first.
 *
 * ⚠️ THE PAGE, NOT THE WEB'S CARD: `bare` drops the view's card and head
 * (the native head carries the title and ✕) and trades the drop zone for
 * an attach row.
 *
 * ⚠️ THE KEPT TASKS ARE ORDINARY QUEUED `task.create`s, not the web's online
 * posts: each lands in this phone's store at once, carries its own
 * `client_token`, and replays safely — then a sync pulls, as a merge does.
 *
 * ⚠️ ONLINE-ONLY TO READ, and it says so: with no connection it draws the
 * offline line and nothing else. ONE document, not five: the uploader port
 * sends one file per request (`deviceUploader`).
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, View } from 'react-native';

import {
  PlanWithAiModal, type PlanBoard, type PlanLabel, type PlanSection, type PlanTaskProposal,
} from '@piju/ui/components/app/plan/PlanWithAiModal';
import { taskDetailLabels, taskDetailT } from '@piju/ui/task-detail-labels';
import { createTask } from '@piju/core/actions/write';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { extractPlan, PLAN_FILE_MAX_BYTES } from '@piju/core/wire/online';
import { localQuickAddPort } from '@piju/ui/components/app/quickAdd/localPort';
import type { Pickable } from '@piju/core/wire/attachments';

import { SharedTokens } from '../SharedTokens';
import { CameraDenied, pickDocument, takePhoto } from '../attach';
import { deviceRandomBytes, deviceUploader } from '../platform';
import { Glyph, ICON, type IconName } from '../icons';
import { colour, themed } from '../theme';
import { useApp } from '../state';
import { useFootPad } from './PlanCloseScreen';

/** The view's Font Awesome names, drawn in this app's set — `StatsScreen`'s `glyphFor`. */
const GLYPHS: Record<string, IconName> = {
  'fas fa-table-columns': 'board', 'fas fa-chevron-down': 'expand', 'fas fa-check': 'tick',
  'fas fa-wand-magic-sparkles': 'ai', 'fas fa-paperclip': 'attach', 'fas fa-xmark': 'close',
};

function glyphFor(name: string): React.ReactNode {
  const drawn = GLYPHS[name];

  // The wand only rides the primary button now (the head is native): white on accent.
  return drawn ? <Glyph name={drawn} size={ICON.inline} color={drawn === 'ai' ? colour.onAccent : colour.inkSoft} /> : null;
}

export function PlanWithAiScreen({ spaceId, seed, onClose, onAdded }: {
  /** The board it was opened from, picked first when the reader may write to it. */
  spaceId?: number;
  /** Material to start from — a note's "Make tasks" (D6 of the notes bigger-items plan). */
  seed?: string;
  onClose: () => void;
  /** Said once the kept tasks are held — the web's success flash. */
  onAdded: (sentence: string) => void;
}): React.ReactElement {
  const app = useApp();
  const t = taskDetailT(app.locale);
  const foot = useFootPad();
  const transport = app.offline ? null : app.transport;

  const [boards, setBoards] = useState<PlanBoard[]>([]);
  const [boardId, setBoardId] = useState<number | null>(null);
  const [preferred, setPreferred] = useState<number | null>(null);
  const [text, setText] = useState(seed ?? '');
  const [files, setFiles] = useState<Pickable[]>([]);
  const [reviewing, setReviewing] = useState(false);
  const [tasks, setTasks] = useState<PlanTaskProposal[]>([]);
  const [sections, setSections] = useState<PlanSection[]>([]);
  const [labels, setLabels] = useState<PlanLabel[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  // ⚠️ READ WHEN AN ANSWER LANDS, NOT WHEN THE PRESS HAPPENED: a slow answer
  // about a board the reader has since left is dropped against this.
  const boardRef = useRef<number | null>(null);
  boardRef.current = boardId;
  // Set before the first await, so a second tap on Add finds it at once.
  const busyRef = useRef(false);

  useEffect(() => {
    let live = true;
    // Only `loadBoards()` is asked of this port; the rest is quick add's.
    const port = localQuickAddPort({
      db: app.db, random: deviceRandomBytes, openTask: () => {}, changed: () => {}, locale: () => app.locale, pageBoard: () => null,
    });

    void port.loadBoards().then((data) => {
      if (!live) return;
      const personal = data.personal.id === null ? [] : [{ id: Number(data.personal.id), name: String(data.personal.name), workspace: null, tenantId: null, preferred: true }];
      const list: PlanBoard[] = [...personal, ...(data.boards ?? []).map((b) => ({
        id: Number(b.id), name: String(b.name), workspace: b.workspace ? String(b.workspace) : null, tenantId: Number(b.tenant_id), preferred: false,
      }))];

      setBoards(list);
      setPreferred(Number(data.preferred ?? 0) || null);
      setStatus(list.length === 0 ? t('ai_extract_no_boards') : '');
      setBoardId(spaceId !== undefined && list.some((b) => b.id === spaceId) ? spaceId : list[0]?.id ?? null);
    }).catch(() => { if (live) setStatus(t('ai_extract_failed')); });

    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.db, spaceId]);

  const startOver = (id: number): void => {
    setBoardId(id);
    setTasks([]);
    setSections([]);
    setLabels([]);
    setReviewing(false);
    setStatus('');
  };

  const selectBoard = (id: number): void => {
    if (id === boardId) return;
    if (!reviewing || tasks.length === 0) {
      setBoardId(id);

      return;
    }

    Alert.alert(t('ai_extract_board_change_title'), t('ai_extract_board_change_body'), [
      { text: t('confirm_cancel'), style: 'cancel' },
      { text: t('ai_extract_board_change_go'), style: 'destructive', onPress: () => startOver(id) },
    ]);
  };

  const browse = (pick: () => Promise<Pickable | null> = pickDocument): void => {
    void pick().then((file) => {
      if (file) setFiles([file]);
    }).catch((error: unknown) => {
      if (!(error instanceof CameraDenied)) {
        setStatus(t('ai_extract_failed'));

        return;
      }

      // Its own sentence, and the one place the reader can change it.
      setStatus(t('ai_extract_camera_denied'));
      Alert.alert(t('ai_extract_camera_denied'), undefined, [
        { text: t('confirm_cancel'), style: 'cancel' },
        { text: t('ai_extract_open_settings'), onPress: () => void Linking.openSettings() },
      ]);
    });
  };

  const extract = (): void => {
    if (busy || boardId === null) return;
    // Reading needs the server — the offline line is already on screen; adding
    // the kept tasks does not (they queue).
    if (transport === null) return;
    const asked = boardId;
    const file = files[0];

    // ⚠️ A DOCUMENT IS NEVER DROPPED SILENTLY: with no pairing to upload it
    // under, the reader is told, rather than handed tasks from the notes alone.
    if (file && !app.pairing) {
      setStatus(taskDetailLabels(app.locale).openFileUnpaired);

      return;
    }

    const document = file && app.pairing
      ? { upload: deviceUploader, baseUrl: app.serverUrl, token: app.pairing.token, file }
      : undefined;

    setBusy(true);
    setStatus(t('ai_extract_waiting'));
    void extractPlan(transport, asked, text, mintIdempotencyKey(deviceRandomBytes), document)
      .then(({ ok, body }) => {
        // A slow answer about a board the reader has since left is dropped.
        if (Number(body.space_id ?? asked) !== boardRef.current) {
          setStatus('');

          return;
        }
        if (!ok) {
          // The server's own sentence first; the 5 MB one only for the
          // phone's pre-upload refusal, which carries none.
          setStatus(body.message || (body.error === 'file_too_big' && file
            ? t('ai_extract_file_too_big', { name: file.name, size: PLAN_FILE_MAX_BYTES / (1024 * 1024) })
            : t('ai_extract_failed')));

          return;
        }

        setSections(body.sections ?? []);
        setLabels(body.labels ?? []);
        setTasks((body.tasks ?? []).map((task) => ({
          ...task, priority: task.priority ?? '', section_id: task.section_id ?? null, label_ids: task.label_ids ?? [], keep: true,
        })));
        setReviewing(true);
        setStatus('');
      })
      .catch(() => setStatus(taskDetailLabels(app.locale).needsConnection))
      .finally(() => setBusy(false));
  };

  const accept = async (): Promise<void> => {
    if (busyRef.current || boardId === null) return;
    busyRef.current = true;
    try {
      await acceptKept(boardId);
    } finally {
      busyRef.current = false;
    }
  };

  const acceptKept = async (boardId: number): Promise<void> => {
    const kept = tasks.filter((task) => task.keep && task.title.trim() !== '');
    // The board's own workspace, from the store that listed it.
    const tenantId = Number((await app.db.get<{ tenant_id: number }>('select tenant_id from spaces where id = ? limit 1', [boardId]))?.tenant_id ?? 0);

    // ⚠️ NEVER QUEUED UNDER NO WORKSPACE: the server refuses a batch naming
    // workspace 0 whole, so every kept task would be lost at the next sync.
    if (!tenantId) {
      setStatus(t('save_failed'));

      return;
    }

    if (kept.length === 0) {
      setStatus(t('ai_extract_none_kept'));

      return;
    }

    setBusy(true);
    const made: PlanTaskProposal[] = [];

    for (const task of kept) {
      try {
        await createTask(app.db, tenantId, {
          spaceId: boardId,
          title: task.title.trim(),
          parsed: true,
          description: task.description?.trim() || null,
          due_date: task.due_date || null,
          due_time: null,
          duration_minutes: null,
          priority: task.priority || null,
          sectionId: task.section_id ?? null,
          label_ids: task.label_ids ?? [],
        }, Date.now(), deviceRandomBytes);
        made.push(task);
      } catch {
        // Left on screen for another try, as the web leaves a refused row.
      }
    }

    setBusy(false);
    setTasks((was) => was.filter((task) => !made.includes(task)));
    if (made.length > 0) {
      await app.touch();
      void app.syncNow();
    }

    if (made.length === 0) {
      setStatus(t('ai_extract_failed'));
    } else if (made.length < kept.length) {
      setStatus(t('ai_extract_partly', { added: made.length, count: kept.length }));
    } else {
      onAdded(made.length === 1 ? t('ai_extract_added_one') : t('ai_extract_added', { count: made.length }));
      onClose();
    }
  };

  const words = useMemo(() => ({
    title: t('ai_extract_title'), intro: t('ai_extract_intro'), boardLabel: t('ai_extract_board_label'),
    searchSpaces: t('spaces_search_placeholder'), notesLabel: t('ai_extract_material_label'),
    notesPlaceholder: t('ai_extract_material_placeholder'), documentsLabel: t('ai_extract_files_label'),
    dropDocuments: t('ai_extract_files_drop'), chooseFiles: t('ai_extract_files_add'), filesHint: t('ai_extract_files_hint'), attachDocument: t('ai_extract_attach'), scanDocument: t('ai_extract_scan'),
    close: t('close'), findTasks: t('ai_extract_go'), reading: t('ai_extract_waiting'), reviewNote: t('ai_extract_note'),
    changeMaterial: t('ai_extract_back'), addTasks: t('ai_extract_accept'), addTasksCount: t('ai_extract_accept_count'),
    addOneTask: t('ai_extract_accept_one'), titleField: t('ai_extract_field_title'),
    descriptionField: t('ai_extract_field_description'), dueField: t('ai_extract_field_due'),
    priorityField: t('ai_extract_field_priority'), sectionField: t('ai_extract_field_section'),
    labelsField: t('ai_extract_field_labels'), none: t('ai_extract_none'), priorityLow: t('priority_low'),
    priorityMedium: t('priority_medium'), priorityHigh: t('priority_high'), priorityUrgent: t('priority_urgent'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [app.locale]);

  return (
    <SharedTokens>
      <View style={[styles.screen, { paddingBottom: foot }]} testID="plan-with-ai-screen">
        <PlanWithAiModal
          isReviewing={reviewing}
          busy={busy}
          extractDisabled={transport === null}
          // Offline, the compose step says so up front; a review in hand can still be added.
          statusMessage={status || (transport === null && !reviewing ? taskDetailLabels(app.locale).needsConnection : '')}
          boards={boards}
          selectedBoardId={boardId}
          preferredWorkspaceId={preferred}
          onSelectBoard={selectBoard}
          materialText={text}
          onChangeMaterialText={setText}
          // The view reads a chip's name and size and nothing else of a `File`.
          files={files.map((file) => ({ name: file.name, size: file.size ?? 0 })) as unknown as File[]}
          onTriggerBrowse={() => browse()}
          onScan={() => browse(takePhoto)}
          onRemoveFile={() => setFiles([])}
          tasks={tasks}
          onChangeTask={(index, patch) => setTasks((was) => was.map((task, i) => (i === index ? { ...task, ...patch } : task)))}
          sections={sections}
          labels={labels}
          onExtract={extract}
          onAccept={() => void accept()}
          onBack={() => { setReviewing(false); setStatus(''); }}
          onClose={onClose}
          labelsText={words}
          icon={glyphFor}
          bare
        />
      </View>
    </SharedTokens>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
}));
