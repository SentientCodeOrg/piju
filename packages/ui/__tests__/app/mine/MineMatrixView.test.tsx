/**
 * `MineMatrixView` — four boxes the board's drag engine reads as columns. The
 * attributes below are what `cardDrag.ts` selects on, so a rename here that
 * the engine does not follow leaves every drop dead without an error.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { MineCardTask, MineCardVocabulary } from '../../../components/app/mine/MineCard';
import { MineMatrixView, type MineMatrixViewProps } from '../../../components/app/mine/MineMatrixView';

const vocabulary: MineCardVocabulary = {
  markComplete: 'Mark complete', markIncomplete: 'Mark incomplete', rowMenu: 'More actions', priorityUrgent: 'Urgent', repeats: 'Repeat', subtasks: 'Sub-tasks',
};

const task = (id: number, title: string): MineCardTask => ({
  id, title, kind: 'task', kindLabel: null, done: false, canEdit: true, priority: 'medium', rank: '', dueValue: '', due: null, assignee: null,
  labels: [], fields: [], fieldsOwned: true, approval: null, repeats: false, blockedCount: 0, blockedTooltip: '', subtasksCount: 0,
  completedSubtasksCount: 0, boardCount: 1, context: null,
});

function draw(over: Partial<MineMatrixViewProps> = {}) {
  const props: MineMatrixViewProps = {
    quadrants: [
      { key: 'do', title: 'Do now', count: 2, tasks: [task(1, 'First'), task(2, 'Second')] },
      { key: 'plan', title: 'Plan', count: 0, tasks: [] },
      { key: 'delegate', title: 'Hand off', count: 1, tasks: [task(3, 'Third')] },
      { key: 'drop', title: 'Drop', count: 0, tasks: [] },
    ],
    cardVocabulary: vocabulary,
    footer: null,
    icon: () => null,
    onOpenTask: vi.fn(),
    onRowMenu: vi.fn(),
    onToggleDone: vi.fn(),
    testID: 'matrix',
    ...over,
  };

  return { props, ...render(<MineMatrixView {...props} />) };
}

describe('MineMatrixView', () => {
  it('draws each quadrant as a board column with a drop zone, keyed by lane', () => {
    draw();

    const columns = [...document.querySelectorAll('[data-mine-board-column]')];

    expect(columns.map((one) => one.getAttribute('data-lane-key'))).toEqual(['do', 'plan', 'delegate', 'drop']);
    expect(columns.every((one) => one.querySelector('[data-tasks-dropzone]') !== null)).toBe(true);
    expect(document.getElementById('tasks-matrix')).not.toBeNull();
  });

  it('puts every card directly in its zone, as the engine needs, with the title and count in the head', () => {
    draw();

    const zone = document.querySelector('[data-lane-key="do"] [data-tasks-dropzone]')!;

    expect([...zone.children].map((one) => one.getAttribute('data-task-id'))).toEqual(['1', '2']);
    expect(screen.getByTestId('matrix-count-do').textContent).toBe('2');
    expect(screen.getByText('Hand off')).toBeTruthy();
  });

  it('keeps an empty quadrant droppable and says how many it left off in the footer', () => {
    draw({ footer: 'Showing 3 of 9' });

    expect(document.querySelector('[data-lane-key="drop"] [data-tasks-dropzone]')!.children).toHaveLength(0);
    expect(screen.getByTestId('matrix-footer').textContent).toBe('Showing 3 of 9');
  });

  it('opens a card by its title', () => {
    const { props } = draw();

    fireEvent.click(screen.getByText('Third'));

    expect(props.onOpenTask).toHaveBeenCalledWith(3);
  });
});
