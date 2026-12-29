import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  PlanWithAiModal,
  type PlanBoard,
  type PlanTaskProposal,
  type PlanWithAiLabels,
  type PlanWithAiModalProps,
} from '../../../components/app/plan/PlanWithAiModal';

const LABELS: PlanWithAiLabels = {
  title: 'Plan with AI',
  intro: 'Paste what you have and drop the documents that go with it.',
  boardLabel: 'Where these tasks go',
  searchSpaces: 'Search spaces...',
  notesLabel: 'Notes and instructions',
  notesPlaceholder: 'e.g. Minutes of meeting',
  documentsLabel: 'Documents',
  dropDocuments: 'Drop documents here',
  chooseFiles: 'or choose them from your computer',
  filesHint: 'PDFs, images — up to :max files, :size MB each.',
  close: 'Close',
  findTasks: 'Find the tasks',
  reading: 'Reading what you gave it…',
  reviewNote: 'Nothing is created yet.',
  changeMaterial: 'Change the material',
  addTasks: 'Add these tasks',
  addTasksCount: 'Add :count tasks',
  addOneTask: 'Add 1 task',
  titleField: 'Title',
  descriptionField: 'Description',
  dueField: 'Due',
  priorityField: 'Priority',
  sectionField: 'Section',
  labelsField: 'Labels',
  none: 'None',
  priorityLow: 'Low',
  priorityMedium: 'Medium',
  priorityHigh: 'High',
  priorityUrgent: 'Urgent',
};

const SAMPLE_BOARDS: PlanBoard[] = [
  { id: 1, name: 'Personal Tasks', workspace: null, tenantId: null, preferred: true },
  { id: 2, name: 'Marketing', workspace: 'Acme Corp', tenantId: 20, preferred: false },
  { id: 3, name: 'Development', workspace: 'Acme Corp', tenantId: 20, preferred: false },
];

function defaultProps(overrides: Partial<PlanWithAiModalProps> = {}): PlanWithAiModalProps {
  return {
    isReviewing: false,
    busy: false,
    statusMessage: '',
    boards: SAMPLE_BOARDS,
    selectedBoardId: 1,
    preferredWorkspaceId: 20,
    onSelectBoard: vi.fn(),
    materialText: '',
    onChangeMaterialText: vi.fn(),
    files: [],
    onTriggerBrowse: vi.fn(),
    onRemoveFile: vi.fn(),
    tasks: [],
    onChangeTask: vi.fn(),
    sections: [],
    labels: [],
    onExtract: vi.fn(),
    onAccept: vi.fn(),
    onBack: vi.fn(),
    onClose: vi.fn(),
    labelsText: LABELS,
    ...overrides,
  };
}

describe('PlanWithAiModal', () => {
  it('renders compose phase with header, board selector, textarea, and dropzone', () => {
    render(<PlanWithAiModal {...defaultProps()} />);

    expect(screen.getByText('Plan with AI')).toBeTruthy();
    expect(screen.getByText('Personal Tasks')).toBeTruthy();
    expect(screen.getByPlaceholderText('e.g. Minutes of meeting')).toBeTruthy();
    expect(screen.getByText('Drop documents here')).toBeTruthy();
    expect(screen.getByText('Find the tasks')).toBeTruthy();
  });

  it('disables "Find the tasks" button when text and files are empty', () => {
    const onExtract = vi.fn();
    render(<PlanWithAiModal {...defaultProps({ materialText: '', files: [], onExtract })} />);

    const goBtn = screen.getByTestId('plan-with-ai-go');
    fireEvent.click(goBtn);
    expect(onExtract).not.toHaveBeenCalled();
  });

  it('enables "Find the tasks" button when material text is typed', () => {
    const onExtract = vi.fn();
    render(
      <PlanWithAiModal
        {...defaultProps({ materialText: 'Build new landing page', onExtract })}
      />,
    );

    const goBtn = screen.getByTestId('plan-with-ai-go');
    fireEvent.click(goBtn);
    expect(onExtract).toHaveBeenCalledTimes(1);
  });

  it('filters boards in dropdown by search query', () => {
    const onSelectBoard = vi.fn();
    render(<PlanWithAiModal {...defaultProps({ onSelectBoard })} />);

    // Open dropdown
    fireEvent.click(screen.getByTestId('plan-with-ai-board-select'));
    expect(screen.getByTestId('plan-with-ai-board-panel')).toBeTruthy();

    // Type filter
    const searchInput = screen.getByTestId('plan-with-ai-board-search');
    fireEvent.change(searchInput, { target: { value: 'Marketing' } });

    expect(screen.getByText('Marketing')).toBeTruthy();
    expect(screen.queryByText('Development')).toBeNull();

    // Pick board
    fireEvent.click(screen.getByTestId('plan-with-ai-board-option-2'));
    expect(onSelectBoard).toHaveBeenCalledWith(2);
  });

  it('renders attached file chips with remove button', () => {
    const onRemoveFile = vi.fn();
    const fakeFile = new File(['content'], 'brief.pdf', { type: 'application/pdf' });

    render(<PlanWithAiModal {...defaultProps({ files: [fakeFile], onRemoveFile })} />);

    expect(screen.getByText('brief.pdf')).toBeTruthy();
    fireEvent.click(screen.getByTestId('plan-with-ai-remove-file-0'));
    expect(onRemoveFile).toHaveBeenCalledWith(0);
  });

  it('renders review phase with task cards and editable fields', () => {
    const proposals: PlanTaskProposal[] = [
      {
        title: 'Design header',
        description: 'Use the new Figma tokens',
        due_date: '2026-10-01',
        priority: 'high',
        section_id: 5,
        label_ids: [101],
        keep: true,
      },
      {
        title: 'Draft copy',
        description: 'Send to marketing lead',
        keep: true,
      },
    ];

    const onChangeTask = vi.fn();
    const onAccept = vi.fn();

    render(
      <PlanWithAiModal
        {...defaultProps({
          isReviewing: true,
          tasks: proposals,
          sections: [{ id: 5, name: 'In Progress' }],
          labels: [{ id: 101, name: 'Design' }],
          onChangeTask,
          onAccept,
        })}
      />,
    );

    expect(screen.getByText('Nothing is created yet.')).toBeTruthy();
    expect(screen.getByDisplayValue('Design header')).toBeTruthy();
    expect(screen.getByDisplayValue('Use the new Figma tokens')).toBeTruthy();
    expect(screen.getByDisplayValue('2026-10-01')).toBeTruthy();

    // Ticking keep button
    fireEvent.click(screen.getByTestId('plan-with-ai-task-keep-0'));
    expect(onChangeTask).toHaveBeenCalledWith(0, { keep: false });

    // Accept button counts 2 kept tasks
    const acceptBtn = screen.getByTestId('plan-with-ai-accept');
    expect(acceptBtn.textContent).toContain('Add 2 tasks');

    fireEvent.click(acceptBtn);
    expect(onAccept).toHaveBeenCalledTimes(1);
  });

  it('bare: no head of its own, and an attach row where the drop zone was (the phone)', () => {
    const onTriggerBrowse = vi.fn();
    render(<PlanWithAiModal {...defaultProps({ bare: true, onTriggerBrowse, labelsText: { ...defaultProps().labelsText, attachDocument: 'Attach a document' } })} />);

    expect(screen.queryByTestId('plan-with-ai-close')).toBeNull();
    expect(screen.queryByTestId('plan-with-ai-cancel')).toBeNull();
    expect(screen.queryByTestId('plan-with-ai-dropzone')).toBeNull();
    expect(screen.queryByText('Drop documents here')).toBeNull();

    fireEvent.click(screen.getByText('Attach a document'));
    expect(onTriggerBrowse).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('plan-with-ai-scan')).toBeNull();
  });

  it('bare with onScan: a Scan button beside the attach row', () => {
    const onScan = vi.fn();
    render(<PlanWithAiModal {...defaultProps({ bare: true, onScan, labelsText: { ...defaultProps().labelsText, scanDocument: 'Scan' } })} />);

    fireEvent.click(screen.getByText('Scan'));
    expect(onScan).toHaveBeenCalledTimes(1);
  });
});
