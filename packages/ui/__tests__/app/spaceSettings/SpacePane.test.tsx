/**
 * `SpacePane` — archive/restore is one button that swaps, delete is always
 * present beside it, and no confirm is drawn here (the container's job).
 * Duplicate / Save as template open inline panels when `canSeed`.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SpacePane, type SpacePaneProps } from '../../../components/app/spaceSettings/SpacePane';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const TEXT = {
  heading: 'Space',
  hint: 'Settings for the whole board.',
  dangerZone: 'Danger zone',
  archiveHint: 'Archiving hides this board from everybody who works on it.',
  restore: 'Restore',
  archive: 'Archive',
  delete: 'Delete',
  duplicate: 'Duplicate',
  saveAsTemplate: 'Save as template',
  copyName: 'Copy of Demo',
  copyAccess: 'Also copy people and teams',
  duplicateGo: 'Duplicate space',
  saveTemplateGo: 'Save template',
  templateName: 'Template name',
  templateDescription: 'Description',
  templateSaved: 'Template saved.',
  cancel: 'Cancel',
  parts: {
    sections: 'Sections',
    labels: 'Labels',
    fields: 'Fields',
    saved_views: 'Views',
    tabs: 'Tabs',
  },
};

function props(overrides: Partial<SpacePaneProps> = {}): SpacePaneProps {
  return {
    archived: false,
    canSeed: false,
    text: TEXT,
    icon,
    onArchive: vi.fn(),
    onRestore: vi.fn(),
    onDelete: vi.fn(),
    onDuplicate: vi.fn(),
    onSaveTemplate: vi.fn(),
    testID: 'space',
    ...overrides,
  };
}

describe('not archived', () => {
  it('draws Archive, not Restore', () => {
    render(<SpacePane {...props({ archived: false })} />);

    expect(screen.getByTestId('space-archive')).toBeTruthy();
    expect(screen.queryByTestId('space-restore')).toBeNull();
  });

  it('pressing Archive calls onArchive', () => {
    const onArchive = vi.fn();

    render(<SpacePane {...props({ archived: false, onArchive })} />);
    fireEvent.click(screen.getByTestId('space-archive'));

    expect(onArchive).toHaveBeenCalledTimes(1);
  });
});

describe('archived', () => {
  it('draws Restore, not Archive', () => {
    render(<SpacePane {...props({ archived: true })} />);

    expect(screen.getByTestId('space-restore')).toBeTruthy();
    expect(screen.queryByTestId('space-archive')).toBeNull();
  });

  it('pressing Restore calls onRestore', () => {
    const onRestore = vi.fn();

    render(<SpacePane {...props({ archived: true, onRestore })} />);
    fireEvent.click(screen.getByTestId('space-restore'));

    expect(onRestore).toHaveBeenCalledTimes(1);
  });
});

describe('delete', () => {
  it('is drawn whether or not the board is archived', () => {
    render(<SpacePane {...props({ archived: false })} />);
    expect(screen.getByTestId('space-delete')).toBeTruthy();

    render(<SpacePane {...props({ archived: true })} />);
    expect(screen.getAllByTestId('space-delete').length).toBeGreaterThan(0);
  });

  it('pressing it calls onDelete directly — no confirm dialog in this file', () => {
    const onDelete = vi.fn();

    render(<SpacePane {...props({ onDelete })} />);
    fireEvent.click(screen.getByTestId('space-delete'));

    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});

describe('the danger block', () => {
  it('wraps both controls in one ruled-off block', () => {
    render(<SpacePane {...props()} />);

    const danger = screen.getByTestId('space-danger');

    expect(danger.contains(screen.getByTestId('space-archive'))).toBe(true);
    expect(danger.contains(screen.getByTestId('space-delete'))).toBe(true);
  });
});

describe('seed actions', () => {
  it('are hidden when canSeed is false', () => {
    render(<SpacePane {...props({ canSeed: false })} />);

    expect(screen.queryByTestId('space-duplicate')).toBeNull();
    expect(screen.queryByTestId('space-save-template')).toBeNull();
  });

  it('draws Duplicate and Save as template when canSeed', () => {
    render(<SpacePane {...props({ canSeed: true })} />);

    expect(screen.getByTestId('space-duplicate')).toBeTruthy();
    expect(screen.getByTestId('space-save-template')).toBeTruthy();
  });

  it('submits a duplicate draft with the default name and all parts', () => {
    const onDuplicate = vi.fn();

    render(<SpacePane {...props({ canSeed: true, onDuplicate })} />);
    fireEvent.click(screen.getByTestId('space-duplicate'));
    fireEvent.click(screen.getByTestId('space-duplicate-go'));

    expect(onDuplicate).toHaveBeenCalledWith({
      name: 'Copy of Demo',
      parts: ['sections', 'labels', 'fields', 'saved_views', 'tabs'],
      copyAccess: false,
    });
  });

  it('submits a template draft with the typed name', async () => {
    const onSaveTemplate = vi.fn().mockResolvedValue(undefined);

    render(<SpacePane {...props({ canSeed: true, onSaveTemplate, testID: 'space' })} />);
    fireEvent.click(screen.getByTestId('space-save-template'));
    fireEvent.change(screen.getByTestId('space-template-name'), { target: { value: 'Launch kit' } });
    fireEvent.click(screen.getByTestId('space-template-go'));

    expect(onSaveTemplate).toHaveBeenCalledWith({
      name: 'Launch kit',
      description: '',
      parts: ['sections', 'labels', 'fields', 'saved_views', 'tabs'],
    });

    expect((await screen.findByTestId('space-template-saved')).textContent).toBe('Template saved.');
  });
});
