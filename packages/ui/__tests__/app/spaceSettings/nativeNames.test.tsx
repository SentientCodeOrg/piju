/**
 * The four name boxes on a NATIVE `TextInput`: its ref has no `.value`, so a
 * rename has to come from `onChangeText` and an emptied name is put back by a
 * remount. The stand-in below keeps exactly that contract (`primitives.native`
 * forwards `onChangeText`/`onBlur`/`defaultValue`, and the node reads back
 * nothing) — before `./nameDrafts`, every rename here was silently lost.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@piju/ui', async (original) => {
  const React = await import('react');
  const NativeTextInput = React.forwardRef((props: any, ref) => {
    React.useImperativeHandle(ref, () => ({}));

    return React.createElement('input', {
      'data-testid': props.testID,
      defaultValue: props.defaultValue,
      onChange: (event: any) => props.onChangeText?.(event.target.value),
      onBlur: () => props.onBlur?.(),
    });
  });

  return { ...(await original<object>()), TextInput: NativeTextInput };
});

import { ChoiceEditor } from '../../../components/app/spaceSettings/ChoiceEditor';
import { FieldsPane } from '../../../components/app/spaceSettings/FieldsPane';
import { LabelsPane } from '../../../components/app/spaceSettings/LabelsPane';
import { SectionsPane } from '../../../components/app/spaceSettings/SectionsPane';

const text = new Proxy({}, { get: (_, key) => String(key) }) as any;
const caps = { sectionName: 120, labelName: 60, fieldName: 60, choiceLabel: 60, publishTitle: 160, description: 1000 };
const colour = { hex: '#667eea', colored: null };
const common = {
  canEdit: true,
  text,
  colourText: { dialog: 'Colour', custom: 'Custom' },
  palette: [{ hex: '#667eea', label: 'Indigo' }],
  defaultColour: '#667eea',
  caps,
  openColour: null,
  icon: () => null,
  onColour: vi.fn(),
  onDelete: vi.fn(),
  onDraft: vi.fn(),
  onAdd: vi.fn(),
  onColourOpen: vi.fn(),
  onColourClose: vi.fn(),
};

const panes: Array<[string, (onRename: (...args: unknown[]) => void) => React.ReactElement, string]> = [
  ['LabelsPane', (onRename) => (
    <LabelsPane {...common} rows={[{ id: 1, name: 'Urgent', colour, orgWide: false }]} draft={{ name: '', colour }} onRename={onRename} testID="p" />
  ), 'Urgent'],
  ['SectionsPane', (onRename) => (
    <SectionsPane
      {...common}
      rows={[{ id: 1, name: 'To do', isDone: false, colour, description: '' } as any]}
      editingNote={null}
      draft={{ name: '', isDone: false }}
      onMove={vi.fn()}
      onToggleDone={vi.fn()}
      onNoteOpen={vi.fn()}
      onNoteSave={vi.fn()}
      onNoteCancel={vi.fn()}
      onRename={onRename}
      testID="p"
    />
  ), 'To do'],
  ['FieldsPane', (onRename) => (
    <FieldsPane
      {...common}
      rows={[{ id: 1, name: 'Budget', type: 'text', typeLabel: 'Text', isSelect: false, choices: [] } as any]}
      templates={[]}
      fieldTypes={[{ value: 'text', label: 'Text' }]}
      draft={{ name: '', type: 'text', choices: [] }}
      needsChoicesText="x"
      onChoices={vi.fn()}
      onTemplate={vi.fn()}
      onRename={onRename}
      testID="p"
    />
  ), 'Budget'],
];

describe.each(panes)('%s on a native TextInput', (_name, draw, was) => {
  it('commits a rename typed through onChangeText', () => {
    const onRename = vi.fn();

    render(draw(onRename));
    fireEvent.change(screen.getByTestId('p-name-1'), { target: { value: '  Renamed  ' } });
    fireEvent.blur(screen.getByTestId('p-name-1'));

    expect(onRename).toHaveBeenCalledExactlyOnceWith(1, 'Renamed');
  });

  it('puts an emptied name back and sends nothing', () => {
    const onRename = vi.fn();

    render(draw(onRename));
    fireEvent.change(screen.getByTestId('p-name-1'), { target: { value: '   ' } });
    fireEvent.blur(screen.getByTestId('p-name-1'));

    expect(onRename).not.toHaveBeenCalled();
    expect((screen.getByTestId('p-name-1') as HTMLInputElement).value).toBe(was);
  });

  it('a blur with nothing typed sends nothing', () => {
    const onRename = vi.fn();

    render(draw(onRename));
    fireEvent.blur(screen.getByTestId('p-name-1'));

    expect(onRename).not.toHaveBeenCalled();
  });
});

describe('ChoiceEditor on a native TextInput', () => {
  const draw = (onLabel: (...args: unknown[]) => void): React.ReactElement => (
    <ChoiceEditor
      {...common}
      choices={[{ label: 'Small', colour: { hex: '#667eea', colored: false } }]}
      keyPrefix="f"
      focusIndex={null}
      needsChoicesText="x"
      onLabel={onLabel}
      onClearColour={vi.fn()}
      onRemove={vi.fn()}
      testID="c"
    />
  );

  it('commits a label typed through onChangeText', () => {
    const onLabel = vi.fn();

    render(draw(onLabel));
    fireEvent.change(screen.getByTestId('c-label-0'), { target: { value: 'Tiny' } });
    fireEvent.blur(screen.getByTestId('c-label-0'));

    expect(onLabel).toHaveBeenCalledExactlyOnceWith(0, 'Tiny');
  });

  it('puts an emptied label back and sends nothing', () => {
    const onLabel = vi.fn();

    render(draw(onLabel));
    fireEvent.change(screen.getByTestId('c-label-0'), { target: { value: '' } });
    fireEvent.blur(screen.getByTestId('c-label-0'));

    expect(onLabel).not.toHaveBeenCalled();
    expect((screen.getByTestId('c-label-0') as HTMLInputElement).value).toBe('Small');
  });
});
