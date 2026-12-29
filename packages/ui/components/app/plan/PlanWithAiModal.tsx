/**
 * "Plan with AI" Modal View (Tier A).
 *
 * Portable UI component using `@piju/ui` primitives and theme tokens.
 *
 * Renders two phases behind one shared destination picker:
 * 1. Compose: notes & instructions text area, drag-and-drop document zone
 *    with file chips.
 * 2. Review: list of AI-extracted task proposals with editable titles,
 *    descriptions, due dates, priorities, sections, and board labels.
 *
 * ⚠️ THE BOARD PICKER STAYS UP DURING REVIEW. Sections and labels on the
 * proposals are one board's — changing the destination mid-review must ask
 * before throwing the list away. The host's `onSelectBoard` owns that ask;
 * this view only keeps the trigger reachable so the ask can fire.
 */

import React, { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from '@piju/ui';

import { FieldInput } from '@piju/ui/components/FieldInput';
import { Select } from '../../settings/Select';
import { useTokens } from '@piju/ui/tokens';

export interface PlanBoard {
  id: number;
  name: string;
  workspace: string | null;
  tenantId: number | null;
  preferred: boolean;
}

export interface PlanTaskProposal {
  title: string;
  description?: string;
  due_date?: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent' | '';
  section_id?: number | null;
  label_ids?: number[];
  keep: boolean;
  client_token?: string;
}

export interface PlanSection {
  id: number;
  name: string;
}

export interface PlanLabel {
  id: number;
  name: string;
  color?: string;
}

export interface PlanWithAiLabels {
  title: string;
  intro: string;
  boardLabel: string;
  searchSpaces: string;
  notesLabel: string;
  notesPlaceholder: string;
  documentsLabel: string;
  dropDocuments: string;
  chooseFiles: string;
  filesHint: string;
  /** `bare` only: the one control a phone offers instead of the drop zone. */
  attachDocument?: string;
  /** `bare` with `onScan` only: the camera's button beside it. */
  scanDocument?: string;
  close: string;
  findTasks: string;
  reading: string;
  reviewNote: string;
  changeMaterial: string;
  addTasks: string;
  addTasksCount: string;
  addOneTask: string;
  titleField: string;
  descriptionField: string;
  dueField: string;
  priorityField: string;
  sectionField: string;
  labelsField: string;
  none: string;
  priorityLow: string;
  priorityMedium: string;
  priorityHigh: string;
  priorityUrgent: string;
}

export interface PlanWithAiModalProps {
  isReviewing: boolean;
  busy: boolean;
  extractDisabled?: boolean;
  maxFiles?: number;
  statusMessage?: string;
  isDragOver?: boolean;

  boards: PlanBoard[];
  selectedBoardId: number | null;
  preferredWorkspaceId: number | null;
  onSelectBoard: (id: number) => void;

  materialText: string;
  onChangeMaterialText: (text: string) => void;
  files: File[];
  onTriggerBrowse?: () => void;
  onRemoveFile: (index: number) => void;

  tasks: PlanTaskProposal[];
  onChangeTask: (index: number, patch: Partial<PlanTaskProposal>) => void;
  sections: PlanSection[];
  labels: PlanLabel[];

  onExtract: () => void;
  onAccept: () => void;
  onBack: () => void;
  onClose: () => void;

  /**
   * The phone's page rather than the web's card: no card, border or head of
   * its own (the host's native head carries the title and ✕), and an attach
   * row in place of the desktop drop zone. The web never sets it.
   */
  bare?: boolean;
  /** `bare` only: photograph a page (a list, a whiteboard, a letter) as the document. */
  onScan?: () => void;

  labelsText: PlanWithAiLabels;
  icon?: (glyph: string) => React.ReactNode;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function PlanWithAiModal(props: PlanWithAiModalProps): React.ReactElement {
  const tokens = useTokens();
  const { labelsText } = props;

  const [boardDropdownOpen, setBoardDropdownOpen] = useState(false);
  const [boardSearch, setBoardSearch] = useState('');

  const selectedBoard = useMemo(
    () => props.boards.find((b) => b.id === props.selectedBoardId) ?? null,
    [props.boards, props.selectedBoardId],
  );

  // Group and filter boards for selector
  const groupedBoards = useMemo(() => {
    const term = boardSearch.trim().toLowerCase();
    const filtered = props.boards.filter((b) => {
      if (!term) return true;
      return (
        b.name.toLowerCase().includes(term) ||
        (b.workspace && b.workspace.toLowerCase().includes(term))
      );
    });

    // Collision detection for duplicate names within same workspace
    const counts = new Map<string, number>();
    filtered.forEach((b) => {
      const key = `${b.name}\0${b.workspace ?? ''}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });

    const withHints = filtered.map((b) => {
      const key = `${b.name}\0${b.workspace ?? ''}`;
      const hasCollision = (counts.get(key) ?? 0) > 1;
      return { ...b, hint: hasCollision ? `#${b.id}` : null };
    });

    const groups: { key: string; name: string; boards: typeof withHints }[] = [];
    const index: Record<string, typeof groups[0]> = {};

    withHints.forEach((b) => {
      const key = b.tenantId === null ? '' : String(b.tenantId);
      if (!index[key]) {
        index[key] = { key, name: b.workspace ?? '', boards: [] };
        groups.push(index[key]);
      }
      if (!index[key].name && b.workspace) {
        index[key].name = b.workspace;
      }
      index[key].boards.push(b);
    });

    const prefKey = props.preferredWorkspaceId === null ? '' : String(props.preferredWorkspaceId);
    const personal = index[''] ?? null;
    let rest = groups.filter((g) => g.key !== '');

    if (prefKey && index[prefKey] && prefKey !== '') {
      rest = [index[prefKey], ...rest.filter((g) => g.key !== prefKey)];
    }

    return personal ? [personal, ...rest] : rest;
  }, [props.boards, boardSearch, props.preferredWorkspaceId]);

  // Count kept tasks for review mode
  const keptCount = useMemo(() => {
    return props.tasks.filter((t) => t.keep && t.title.trim().length > 0).length;
  }, [props.tasks]);

  const acceptLabel = useMemo(() => {
    if (keptCount === 1) return labelsText.addOneTask;
    if (keptCount > 1) {
      return labelsText.addTasksCount.replace(':count', String(keptCount));
    }
    return labelsText.addTasks;
  }, [keptCount, labelsText]);

  const canExtract =
    !props.busy &&
    !props.extractDisabled &&
    (props.materialText.trim().length > 0 || props.files.length > 0) &&
    props.selectedBoardId !== null;

  const canAccept = !props.busy && keptCount > 0;

  const styles = StyleSheet.create({
    container: props.bare ? { flex: 1 } : {
      backgroundColor: tokens['surface'],
      borderRadius: 16,
      width: 580,
      maxWidth: '100%',
      // ⚠️ `vh` IS A BROWSER UNIT: the phone hosts this as a screen of its
      // own (`PlanWithAiScreen.tsx`), so there it fills what it is given.
      maxHeight: Platform.select({ web: '90vh', native: '100%' }),
      flexDirection: 'column',
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: tokens['line'],
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBlock: 20,
      paddingInline: 24,
      borderBottomWidth: 1,
      borderBottomColor: tokens['line-soft'],
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    titleIconWrap: {
      width: 32,
      height: 32,
      borderRadius: 8,
      backgroundColor: tokens['gold-tint'],
      alignItems: 'center',
      justifyContent: 'center',
    },
    titleIconText: {
      color: tokens['gold-ink'],
      fontSize: 16,
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 18,
      lineHeight: 24,
      fontWeight: '700',
      color: tokens['ink'],
    },
    closeButton: {
      width: 32,
      height: 32,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    closeIconText: {
      color: tokens['muted'],
      fontSize: 18,
    },
    scrollContent: {
      paddingBlock: 20,
      paddingInline: 24,
      gap: 16,
    },
    introText: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 20,
      color: tokens['ink-soft'],
    },
    fieldBlock: {
      gap: 6,
    },
    fieldLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      fontWeight: '600',
      color: tokens['ink'],
    },
    boardSelectButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBlock: 10,
      paddingInline: 12,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: tokens['line-strong'],
      backgroundColor: tokens['surface'],
    },
    boardSelectContent: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flex: 1,
    },
    boardSelectText: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 20,
      color: tokens['ink'],
      fontWeight: '500',
    },
    boardPanel: {
      borderWidth: 1,
      borderColor: tokens['line'],
      borderRadius: 8,
      backgroundColor: tokens['surface'],
      marginTop: 4,
      maxHeight: 220,
      overflow: 'hidden',
    },
    boardFilterInput: {
      paddingBlock: 8,
      paddingInline: 12,
      borderBottomWidth: 1,
      borderBottomColor: tokens['line'],
      fontSize: 13,
      lineHeight: 18,
      fontFamily: tokens['font-sans'],
      color: tokens['ink'],
    },
    boardGroupTitle: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 16,
      fontWeight: '700',
      color: tokens['muted'],
      paddingBlock: 6,
      paddingInline: 12,
      backgroundColor: tokens['paper-deep'],
      textTransform: 'uppercase',
    },
    boardOption: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBlock: 8,
      paddingInline: 12,
    },
    boardOptionSelected: {
      backgroundColor: tokens['accent-tint'],
    },
    boardOptionName: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens['ink'],
    },
    boardOptionHint: {
      fontFamily: tokens['font-mono'],
      fontSize: 11,
      lineHeight: 16,
      color: tokens['muted'],
      marginLeft: 6,
    },
    textarea: {
      minHeight: 110,
      paddingBlock: 10,
      paddingInline: 12,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: tokens['line-strong'],
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 20,
      color: tokens['ink'],
      backgroundColor: tokens['surface'],
      textAlignVertical: 'top',
    },
    dropzone: {
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: props.isDragOver ? tokens['accent'] : tokens['line-strong'],
      borderRadius: 12,
      backgroundColor: props.isDragOver ? tokens['accent-tint'] : tokens['surface-2'],
      paddingBlock: 24,
      paddingInline: 16,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    dropIconBadge: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: tokens['gold-tint'],
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 4,
    },
    dropIconText: {
      color: tokens['gold-ink'],
      fontSize: 20,
    },
    dropMainText: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '600',
      color: tokens['ink'],
    },
    dropSubLink: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens['accent-deep'],
      textDecorationLine: 'underline',
    },
    dropHintText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 16,
      color: tokens['muted'],
      marginTop: 2,
    },
    fileChipsList: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 8,
    },
    fileChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingBlock: 4,
      paddingInline: 10,
      borderRadius: 6,
      backgroundColor: tokens['surface-2'],
      borderWidth: 1,
      borderColor: tokens['line'],
    },
    fileChipName: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 16,
      color: tokens['ink'],
      maxWidth: 160,
    },
    fileChipSize: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 16,
      color: tokens['muted'],
    },
    fileChipRemove: {
      padding: 2,
    },
    fileChipRemoveText: {
      fontSize: 13,
      lineHeight: 16,
      color: tokens['muted'],
    },
    statusNotice: {
      paddingBlock: 8,
      paddingInline: 12,
      borderRadius: 8,
      backgroundColor: tokens['paper-deep'],
      borderWidth: 1,
      borderColor: tokens['line'],
    },
    statusNoticeText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens['ink'],
    },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      paddingBlock: 16,
      paddingInline: 24,
      borderTopWidth: 1,
      borderTopColor: tokens['line-soft'],
      gap: 12,
      backgroundColor: props.bare ? undefined : tokens['surface'],
    },
    buttonGhost: {
      paddingBlock: 9,
      paddingInline: 16,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: tokens['line-strong'],
      backgroundColor: tokens['surface'],
      alignItems: 'center',
      justifyContent: 'center',
    },
    buttonGhostText: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '600',
      color: tokens['ink-soft'],
    },
    buttonPrimary: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingBlock: 9,
      paddingInline: 18,
      borderRadius: 8,
      backgroundColor: tokens['forest'],
      opacity: canExtract ? 1 : 0.5,
    },
    buttonPrimaryText: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '600',
      color: '#ffffff',
    },
    buttonAccept: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingBlock: 9,
      paddingInline: 18,
      borderRadius: 8,
      backgroundColor: tokens['forest'],
      opacity: canAccept ? 1 : 0.5,
    },
    buttonAcceptText: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '600',
      color: '#ffffff',
    },
    // Review mode styles
    taskCard: {
      borderWidth: 1,
      borderColor: tokens['line'],
      borderRadius: 10,
      padding: 14,
      gap: 10,
      backgroundColor: tokens['surface'],
    },
    taskRowHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    checkbox: {
      width: 20,
      height: 20,
      borderRadius: 4,
      borderWidth: 1.5,
      borderColor: tokens['line-strong'],
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: tokens['surface'],
    },
    checkboxChecked: {
      backgroundColor: tokens['accent'],
      borderColor: tokens['accent'],
    },
    checkboxMark: {
      color: '#ffffff',
      fontSize: 12,
      fontWeight: '700',
    },
    taskTitleInput: {
      flex: 1,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '600',
      fontFamily: tokens['font-sans'],
      color: tokens['ink'],
      paddingBlock: 4,
      paddingInline: 8,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: tokens['line-soft'],
    },
    taskNoteInput: {
      fontSize: 13,
      lineHeight: 18,
      fontFamily: tokens['font-sans'],
      color: tokens['ink-soft'],
      paddingBlock: 6,
      paddingInline: 8,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: tokens['line-soft'],
      minHeight: 48,
    },
    taskMetaRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
      alignItems: 'flex-start',
    },
    metaItem: {
      minWidth: 130,
      flex: 1,
    },
    labelsWrap: {
      gap: 6,
    },
    labelsChipsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
    labelBadge: {
      paddingBlock: 3,
      paddingInline: 8,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: tokens['line'],
      backgroundColor: tokens['surface-2'],
    },
    labelBadgeActive: {
      borderColor: tokens['accent'],
      backgroundColor: tokens['accent-tint'],
    },
    labelText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 16,
      color: tokens['ink-soft'],
    },
    labelTextActive: {
      color: tokens['accent-deep'],
      fontWeight: '600',
    },
  });

  const priorityOptions = useMemo(
    () => [
      { value: '', label: labelsText.none },
      { value: 'low', label: labelsText.priorityLow },
      { value: 'medium', label: labelsText.priorityMedium },
      { value: 'high', label: labelsText.priorityHigh },
      { value: 'urgent', label: labelsText.priorityUrgent },
    ],
    [labelsText],
  );

  const sectionOptions = useMemo(() => {
    return [
      { value: '', label: labelsText.none },
      ...props.sections.map((s) => ({ value: String(s.id), label: s.name })),
    ];
  }, [props.sections, labelsText]);

  return (
    <View style={styles.container} testID="plan-with-ai-modal">
      {/* Header — the phone's is its native head (`bare`). */}
      {!props.bare && <View style={styles.header}>
        <View style={styles.titleRow}>
          <View style={styles.titleIconWrap}>
            <Text style={styles.titleIconText}>
              {props.icon?.('fas fa-wand-magic-sparkles') ?? '✨'}
            </Text>
          </View>
          <Text style={styles.title}>{labelsText.title}</Text>
        </View>
        <Pressable
          style={styles.closeButton}
          onPress={props.onClose}
          accessibilityLabel={labelsText.close}
          testID="plan-with-ai-close"
        >
          <Text style={styles.closeIconText}>{props.icon?.('fas fa-xmark') ?? '✕'}</Text>
        </Pressable>
      </View>}

      {/* Main Body */}
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <Text style={styles.introText}>
          {!props.isReviewing ? labelsText.intro : labelsText.reviewNote}
        </Text>

        {/* Where these tasks go — compose AND review. Host asks before a
            mid-review switch throws the list away; see the file docblock. */}
        <View style={styles.fieldBlock}>
          <Text style={styles.fieldLabel}>{labelsText.boardLabel}</Text>
          <Pressable
            style={styles.boardSelectButton}
            onPress={() => setBoardDropdownOpen((open) => !open)}
            disabled={props.busy}
            testID="plan-with-ai-board-select"
          >
            <View style={styles.boardSelectContent}>
              <Text>{props.icon?.('fas fa-table-columns') ?? '📋'}</Text>
              <Text style={styles.boardSelectText}>
                {selectedBoard ? selectedBoard.name : '—'}
              </Text>
            </View>
            <Text>{props.icon?.('fas fa-chevron-down') ?? '▼'}</Text>
          </Pressable>

          {boardDropdownOpen && (
            <View style={styles.boardPanel} testID="plan-with-ai-board-panel">
              <FieldInput
                style={styles.boardFilterInput}
                placeholder={labelsText.searchSpaces}
                defaultValue={boardSearch}
                onChangeText={setBoardSearch}
                autoFocus
                testID="plan-with-ai-board-search"
              />
              <ScrollView style={{ maxHeight: 160 }}>
                {groupedBoards.map((group) => (
                  <View key={group.key}>
                    {group.name ? (
                      <Text style={styles.boardGroupTitle}>{group.name}</Text>
                    ) : null}
                    {group.boards.map((b) => {
                      const isSelected = b.id === props.selectedBoardId;
                      return (
                        <Pressable
                          key={b.id}
                          style={[
                            styles.boardOption,
                            isSelected && styles.boardOptionSelected,
                          ]}
                          onPress={() => {
                            setBoardDropdownOpen(false);
                            setBoardSearch('');
                            props.onSelectBoard(b.id);
                          }}
                          testID={`plan-with-ai-board-option-${b.id}`}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <Text style={styles.boardOptionName}>{b.name}</Text>
                            {b.hint ? (
                              <Text style={styles.boardOptionHint}>{b.hint}</Text>
                            ) : null}
                          </View>
                          {isSelected ? (
                            <Text>{props.icon?.('fas fa-check') ?? '✓'}</Text>
                          ) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </ScrollView>
            </View>
          )}
        </View>

        {!props.isReviewing ? (
          /* COMPOSE PHASE */
          <>
            {/* Notes and instructions */}
            <View style={styles.fieldBlock}>
              <Text style={styles.fieldLabel}>{labelsText.notesLabel}</Text>
              <FieldInput
                style={styles.textarea}
                multiline
                numberOfLines={5}
                placeholder={labelsText.notesPlaceholder}
                defaultValue={props.materialText}
                onChangeText={props.onChangeMaterialText}
                editable={!props.busy}
                testID="plan-with-ai-notes"
              />
            </View>

            {/* Documents & Dropzone */}
            <View style={styles.fieldBlock}>
              <Text style={styles.fieldLabel}>{labelsText.documentsLabel}</Text>
              {props.bare ? (
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <Pressable
                    style={[styles.buttonGhost, { flex: 1 }]}
                    onPress={props.onTriggerBrowse}
                    disabled={props.busy || props.files.length > 0}
                    testID="plan-with-ai-attach"
                  >
                    <Text style={styles.buttonGhostText}>{labelsText.attachDocument ?? labelsText.chooseFiles}</Text>
                  </Pressable>
                  {props.onScan && (
                    <Pressable
                      style={[styles.buttonGhost, { flex: 1 }]}
                      onPress={props.onScan}
                      disabled={props.busy || props.files.length > 0}
                      testID="plan-with-ai-scan"
                    >
                      <Text style={styles.buttonGhostText}>{labelsText.scanDocument}</Text>
                    </Pressable>
                  )}
                </View>
              ) : (
              <Pressable
                style={styles.dropzone}
                onPress={props.onTriggerBrowse}
                disabled={props.busy}
                testID="plan-with-ai-dropzone"
              >
                <View style={styles.dropIconBadge}>
                  <Text style={styles.dropIconText}>
                    {props.icon?.('fas fa-cloud-arrow-up') ?? '☁️'}
                  </Text>
                </View>
                <Text style={styles.dropMainText}>{labelsText.dropDocuments}</Text>
                <Text style={styles.dropSubLink}>{labelsText.chooseFiles}</Text>
                <Text style={styles.dropHintText}>
                  {labelsText.filesHint.replace(':max', String(props.maxFiles ?? 5)).replace(':size', '5')}
                </Text>
              </Pressable>
              )}

              {/* Attached file chips */}
              {props.files.length > 0 && (
                <View style={styles.fileChipsList} testID="plan-with-ai-files-list">
                  {props.files.map((file, idx) => (
                    <View key={`${file.name}-${idx}`} style={styles.fileChip}>
                      <Text>{props.icon?.('fas fa-paperclip') ?? '📎'}</Text>
                      <Text style={styles.fileChipName} numberOfLines={1}>
                        {file.name}
                      </Text>
                      <Text style={styles.fileChipSize}>{formatBytes(file.size)}</Text>
                      <Pressable
                        style={styles.fileChipRemove}
                        onPress={() => props.onRemoveFile(idx)}
                        disabled={props.busy}
                        accessibilityLabel={`Remove ${file.name}`}
                        testID={`plan-with-ai-remove-file-${idx}`}
                      >
                        <Text style={styles.fileChipRemoveText}>✕</Text>
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}
            </View>
          </>
        ) : (
          /* REVIEW PHASE */
          <View style={{ gap: 12 }} testID="plan-with-ai-tasks-list">
              {props.tasks.map((task, index) => (
                <View key={index} style={styles.taskCard} testID={`plan-with-ai-task-${index}`}>
                  {/* Head: Checkbox + Title */}
                  <View style={styles.taskRowHead}>
                    <Pressable
                      style={[styles.checkbox, task.keep && styles.checkboxChecked]}
                      onPress={() => props.onChangeTask(index, { keep: !task.keep })}
                      disabled={props.busy}
                      accessibilityLabel={task.keep ? 'Untick task' : 'Keep task'}
                      testID={`plan-with-ai-task-keep-${index}`}
                    >
                      {task.keep && <Text style={styles.checkboxMark}>✓</Text>}
                    </Pressable>
                    <FieldInput
                      key={`title-${index}`}
                      style={styles.taskTitleInput}
                      defaultValue={task.title}
                      onChangeText={(t) => props.onChangeTask(index, { title: t })}
                      placeholder={labelsText.titleField}
                      editable={!props.busy}
                      testID={`plan-with-ai-task-title-${index}`}
                    />
                  </View>

                  {/* Body: Description */}
                  <FieldInput
                    key={`desc-${index}`}
                    style={styles.taskNoteInput}
                    multiline
                    numberOfLines={2}
                    defaultValue={task.description ?? ''}
                    onChangeText={(d) => props.onChangeTask(index, { description: d })}
                    placeholder={labelsText.descriptionField}
                    editable={!props.busy}
                    testID={`plan-with-ai-task-desc-${index}`}
                  />

                  {/* Meta fields: Due date, Priority, Section */}
                  <View style={styles.taskMetaRow}>
                    <View style={styles.metaItem}>
                      <Text style={styles.fieldLabel}>{labelsText.dueField}</Text>
                      <FieldInput
                        key={`due-${index}`}
                        placeholder="YYYY-MM-DD"
                        defaultValue={task.due_date ?? ''}
                        onChangeText={(due) => props.onChangeTask(index, { due_date: due })}
                        editable={!props.busy}
                        testID={`plan-with-ai-task-due-${index}`}
                      />
                    </View>

                    <View style={styles.metaItem}>
                      <Select
                        label={labelsText.priorityField}
                        value={task.priority ?? ''}
                        options={priorityOptions}
                        onChange={(p) =>
                          props.onChangeTask(index, {
                            priority: p as PlanTaskProposal['priority'],
                          })
                        }
                        disabled={props.busy}
                        testID={`plan-with-ai-task-priority-${index}`}
                      />
                    </View>

                    {props.sections.length > 0 && (
                      <View style={styles.metaItem}>
                        <Select
                          label={labelsText.sectionField}
                          value={task.section_id ? String(task.section_id) : ''}
                          options={sectionOptions}
                          onChange={(s) =>
                            props.onChangeTask(index, {
                              section_id: s ? Number(s) : null,
                            })
                          }
                          disabled={props.busy}
                          testID={`plan-with-ai-task-section-${index}`}
                        />
                      </View>
                    )}
                  </View>

                  {/* Labels chips */}
                  {props.labels.length > 0 && (
                    <View style={styles.labelsWrap}>
                      <Text style={styles.fieldLabel}>{labelsText.labelsField}</Text>
                      <View style={styles.labelsChipsRow}>
                        {props.labels.map((label) => {
                          const isTicked = (task.label_ids ?? []).includes(label.id);
                          return (
                            <Pressable
                              key={label.id}
                              style={[styles.labelBadge, isTicked && styles.labelBadgeActive]}
                              onPress={() => {
                                const currentIds = task.label_ids ?? [];
                                const nextIds = isTicked
                                  ? currentIds.filter((id) => id !== label.id)
                                  : [...currentIds, label.id];
                                props.onChangeTask(index, { label_ids: nextIds });
                              }}
                              disabled={props.busy}
                              testID={`plan-with-ai-task-label-${index}-${label.id}`}
                            >
                              <Text
                                style={[styles.labelText, isTicked && styles.labelTextActive]}
                              >
                                {label.name}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  )}
                </View>
              ))}
          </View>
        )}

        {/* Live / Status notice */}
        {Boolean(props.statusMessage) && (
          <View style={styles.statusNotice} testID="plan-with-ai-status">
            <Text style={styles.statusNoticeText}>{props.statusMessage}</Text>
          </View>
        )}
      </ScrollView>

      {/* Footer */}
      <View style={styles.footer}>
        {!props.isReviewing ? (
          <>
            {!props.bare && <Pressable
              style={styles.buttonGhost}
              onPress={props.onClose}
              disabled={props.busy}
              testID="plan-with-ai-cancel"
            >
              <Text style={styles.buttonGhostText}>{labelsText.close}</Text>
            </Pressable>}
            <Pressable
              style={styles.buttonPrimary}
              onPress={props.onExtract}
              disabled={!canExtract}
              testID="plan-with-ai-go"
            >
              <Text style={{ color: '#ffffff' }}>
                {props.icon?.('fas fa-wand-magic-sparkles') ?? '✨'}
              </Text>
              <Text style={styles.buttonPrimaryText}>
                {props.busy ? labelsText.reading : labelsText.findTasks}
              </Text>
            </Pressable>
          </>
        ) : (
          <>
            <Pressable
              style={styles.buttonGhost}
              onPress={props.onBack}
              disabled={props.busy}
              testID="plan-with-ai-back"
            >
              <Text style={styles.buttonGhostText}>{labelsText.changeMaterial}</Text>
            </Pressable>
            <Pressable
              style={styles.buttonAccept}
              onPress={props.onAccept}
              disabled={!canAccept}
              testID="plan-with-ai-accept"
            >
              <Text style={styles.buttonAcceptText}>{acceptLabel}</Text>
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}
