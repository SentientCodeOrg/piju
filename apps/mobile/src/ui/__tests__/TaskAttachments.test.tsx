// @vitest-environment jsdom
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { nativePalette } from '@piju/ui/palette';

vi.mock('react-native', async () => ({
  ...await import('@piju/ui'),
  Platform: { OS: 'ios' },
  // ⚠️ A STUB FOR THE HOLD, NOT FOR THE PRESS. react-native-web's long press is
  // a 500ms timer over pointer events, which jsdom will not drive without fake
  // timers — and simulating it here would be testing THEIR gesture. What this
  // file owns is which file a held row answers with, so the hold arrives as a
  // context menu and the press stays an ordinary click.
  Pressable: ({ onPress, onLongPress, children, testID, accessibilityLabel }: {
    onPress?: () => void;
    onLongPress?: (event: { nativeEvent: { pageX: number; pageY: number } }) => void;
    children: React.ReactNode; testID?: string; accessibilityLabel?: string;
  }) => <button data-testid={testID} aria-label={accessibilityLabel} onClick={onPress} onContextMenu={onLongPress === undefined ? undefined : () => onLongPress({ nativeEvent: { pageX: 120, pageY: 340 } })}>{children}</button>,
}));
// iOS's native row menu, stood in: `native.on` puts the module in the build, `native.groups` keeps what HoldMenu was handed.
const native = vi.hoisted(() => ({ on: false, groups: null as unknown }));
vi.mock('../../../modules/drag-menu', () => ({ get DragMenuRow() { return native.on ? () => null : null; } }));
vi.mock('../MoreMenu', () => ({ HoldMenu: (props: { groups: unknown; children: React.ReactNode }) => { native.groups = props.groups; return <div data-testid="hold-menu">{props.children}</div>; } }));
vi.mock('../state', () => ({ useApp: () => ({ look: { accent: 'indigo' } }) }));
vi.mock('../icons', () => ({ Glyph: () => <span>File</span>, ICON: { inline: 16, tick: 11 } }));
vi.mock('../theme', () => ({
  activeScheme: () => 'dark',
  colour: { faint: '#666', goldInk: '#860', brick: '#a00' },
  space: { sm: 8, lg: 16 }, text: { small: {}, label: {} },
  themed: (factory: () => unknown) => factory(),
}));
import { TaskAttachments } from '../TaskAttachments';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { taskAttachmentStrings } from '../task-attachment-strings';

afterEach(cleanup);
function draw(over: Partial<React.ComponentProps<typeof TaskAttachments>> = {}) {
  return render(<TaskAttachments locale="en" files={null} heading={taskAttachmentStrings.heading} notice={null} {...over} />);
}

describe('native task attachment adapter', () => {
  it('shows loading without claiming that an unread local store is empty', () => {
    draw();
    expect(screen.getByTestId('task-attachments-loading').textContent).toBe(taskDetailLabels('en').loading);
    expect(screen.queryByText(taskAttachmentStrings.empty)).toBeNull();
  });

  // ⚠️ NO "NOTHING ATTACHED YET" LINE — the heading alone says how many, and
  // the Attach control the drawer draws under this list already says what to
  // do about it. A synced empty snapshot draws neither that line nor a
  // loading one.
  it('draws neither an empty line nor a loading one for a synced empty snapshot', () => {
    draw({ files: [] });
    expect(screen.queryByText(taskAttachmentStrings.empty)).toBeNull();
    expect(screen.queryByTestId('task-attachments-loading')).toBeNull();
  });

  it('renders a stored file without preview, download or delete controls', () => {
    draw({ files: [{ id: 1, name: 'brief.pdf', mimeType: 'application/pdf', sizeBytes: 1200, size: '1.2 kB', createdAt: null }] });
    expect(screen.getByText('brief.pdf')).toBeTruthy();
    expect(screen.getByText('1.2 kB')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('supplies native dark tokens without relying on a provider outside the drawer section', () => {
    draw({ files: [{ id: 1, name: 'theme.pdf', mimeType: 'application/pdf', sizeBytes: 1200, size: '1.2 kB', createdAt: null }] });
    const palette = nativePalette('dark', 'indigo', 'ios');
    const expected = document.createElement('div');
    expected.style.color = palette.ink;
    expected.style.backgroundColor = palette.surface;
    document.body.append(expected);
    const label = screen.getByText('theme.pdf');
    const row = screen.getByTestId('task-attachments-list-1');
    expect(getComputedStyle(label).color).toBe(getComputedStyle(expected).color);
    expect(getComputedStyle(row).backgroundColor).toBe(getComputedStyle(expected).backgroundColor);
    expected.remove();
  });

  /**
   * ⚠️ THE ROW IS THE CONTROL, AND THERE IS NO SECOND ONE. The shared list draws
   * its "Open file" text action only when a container names the label, and this
   * one deliberately does not: the whole row is pressable, and the text action
   * was a 14-point target saying the same thing twice.
   */
  it('makes the row itself the way in, and draws no Open beside the size', () => {
    const files = [{ id: 1, name: 'brief.pdf', mimeType: 'application/pdf', sizeBytes: 1200, size: '1.2 kB', createdAt: null }];
    const { unmount } = draw({ files });

    expect(screen.queryByTestId('task-attachments-row-1')).toBeNull();
    unmount();

    draw({ files, onOpen: () => {} });

    expect(screen.getByTestId('task-attachments-row-1')).toBeTruthy();
    expect(screen.queryByText(taskDetailLabels('en').openFile)).toBeNull();
    expect(screen.queryByTestId('task-attachments-list-1-preview')).toBeNull();
  });

  // iOS: the native context menu (Liquid Glass, the row lifted) owns the hold; the app's own menu is not asked.
  it('hands the hold to the native menu where the module is in the build', () => {
    native.on = true;
    const held = vi.fn();
    const files = [{ id: 1, name: 'brief.pdf', mimeType: 'application/pdf', sizeBytes: 1200, size: '1.2 kB', createdAt: null }];
    const groups = [{ key: 'file', items: [{ key: 'open', label: 'Open', onPress: () => {} }] }];

    try {
      draw({ files, onOpen: () => {}, onHold: held, menu: () => groups });
      fireEvent.contextMenu(screen.getByTestId('task-attachments-row-1'));

      expect(screen.getByTestId('hold-menu')).toBeTruthy();
      expect(native.groups).toBe(groups);
      expect(held).not.toHaveBeenCalled();
    } finally {
      native.on = false;
    }
  });

  // The second way to reach a file, beside opening it.
  it('answers a held row with the file behind it', () => {
    const held = vi.fn();
    const files = [
      { id: 1, name: 'brief.pdf', mimeType: 'application/pdf', sizeBytes: 1200, size: '1.2 kB', createdAt: null },
      { id: 2, name: 'clip.mov', mimeType: 'video/quicktime', sizeBytes: 9000, size: '9 kB', createdAt: null },
    ];

    draw({ files, onOpen: () => {}, onHold: held });

    fireEvent.contextMenu(screen.getByTestId('task-attachments-row-2'));

    // ⚠️ AND WITH WHERE THE FINGER WAS, which is what the menu is drawn at.
    expect(held).toHaveBeenCalledWith(files[1], { x: 120, y: 340 });
  });

  // The press answers with the row that was pressed, and with the file behind
  // it: the MIME type and the name are what the device hands to the OS, and
  // neither survives the presentation shape.
  it('opens the file that was pressed, not the first one in the list', () => {
    const opened = vi.fn();
    const files = [
      { id: 1, name: 'brief.pdf', mimeType: 'application/pdf', sizeBytes: 1200, size: '1.2 kB', createdAt: null },
      { id: 2, name: 'clip.mov', mimeType: 'video/quicktime', sizeBytes: 9000, size: '9 kB', createdAt: null },
    ];
    draw({ files, onOpen: opened });

    fireEvent.click(screen.getByTestId('task-attachments-row-2'));

    expect(opened).toHaveBeenCalledTimes(1);
    expect(opened).toHaveBeenCalledWith(files[1]);
  });

  // Owner: the drawer's files sit behind their heading, shut until asked for.
  it('folds the list behind a heading button that says whether it is open, count still showing', () => {
    const files = [{ id: 1, name: 'brief.pdf', mimeType: 'application/pdf', sizeBytes: 1200, size: '1.2 kB', createdAt: null }];
    draw({ files, onOpen: () => {}, fold: true });

    const toggle = screen.getByTestId('task-attachments-fold-toggle');
    expect(toggle.getAttribute('role')).toBe('button');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByTestId('task-attachments-fold').textContent).toContain('1');
    expect(screen.queryByTestId('task-attachments-row-1')).toBeNull();

    fireEvent.click(toggle);

    expect(screen.getByTestId('task-attachments-fold-toggle').getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('task-attachments-row-1')).toBeTruthy();
  });

  // ⚠️ THE WEB NEVER OPENS THE FOLD FOR AN UPLOAD, so the line stays outside it.
  it('keeps the notice visible while the list is folded', () => {
    draw({ files: [{ id: 1, name: 'brief.pdf', mimeType: 'application/pdf', sizeBytes: 1200, size: '1.2 kB', createdAt: null }], fold: true, notice: { kind: 'pending', message: 'Opening…' } });

    expect(screen.queryByTestId('task-attachments-list')).toBeNull();
    expect(screen.getByTestId('task-attachments-pending').textContent).toBe('Opening…');
  });

  it.each(['pending', 'error', 'success'] as const)('retains the upload %s notice alongside the local files', (kind) => {
    draw({ files: [], notice: { kind, message: `${kind} detail` } });
    expect(screen.getByTestId(`task-attachments-${kind}`).textContent).toBe(`${kind} detail`);
  });
});
