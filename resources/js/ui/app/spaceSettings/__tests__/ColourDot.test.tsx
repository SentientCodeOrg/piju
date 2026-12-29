/**
 * `ColourDot` — the three `ColourValue` states, the shared palette, the
 * custom slot and the toggle/pick/close triangle (checklist items 42-48).
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

const renderer = vi.hoisted(() => ({ os: 'web' as 'web' | 'ios' }));

vi.mock('@piju/ui', async (original) => {
  const real = await original<typeof import('@piju/ui')>();

  return {
    ...real,
    Platform: {
      ...real.Platform,
      get OS() {
        return renderer.os;
      },
    },
  };
});

import { ColourDot, type ColourDotProps } from '../ColourDot';
import type { PaletteSwatch } from '@piju/ui/components/app/spaceSettings/types';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const PALETTE: PaletteSwatch[] = [
  { hex: '#64748b', label: 'Slate' },
  { hex: '#667eea', label: 'Indigo' },
  { hex: '#3b82f6', label: 'Blue' },
  { hex: '#14b8a6', label: 'Teal' },
  { hex: '#0ea472', label: 'Green' },
  { hex: '#84cc16', label: 'Lime' },
  { hex: '#f59e0b', label: 'Amber' },
  { hex: '#f97316', label: 'Orange' },
  { hex: '#ef4444', label: 'Red' },
  { hex: '#ec4899', label: 'Pink' },
];

function props(overrides: Partial<ColourDotProps> = {}): ColourDotProps {
  return {
    value: { hex: '#667eea', colored: true },
    label: 'Colour',
    palette: PALETTE,
    defaultColour: '#667eea',
    open: false,
    domId: 'tasks-section-colour-1',
    dialogLabel: 'Colour',
    customLabel: 'Custom colour',
    icon,
    onToggle: vi.fn(),
    onPick: vi.fn(),
    onClose: vi.fn(),
    onKeyDown: vi.fn(),
    testID: 'dot',
    ...overrides,
  };
}

describe('the three states', () => {
  it('paints filled with data-colored="1"', () => {
    render(<ColourDot {...props({ value: { hex: '#3b82f6', colored: true } })} />);

    const dot = screen.getByTestId('dot-dot');

    expect(dot.getAttribute('data-colored')).toBe('1');
    expect(dot.className).not.toMatch(/is-blank/);
  });

  it('paints hollow with data-colored="0" when colored is false', () => {
    render(<ColourDot {...props({ value: { hex: '#3b82f6', colored: false } })} />);

    const dot = screen.getByTestId('dot-dot');

    expect(dot.getAttribute('data-colored')).toBe('0');
  });

  it('carries no data-colored attribute at all when colored is null', () => {
    render(<ColourDot {...props({ value: { hex: '#3b82f6', colored: null } })} />);

    const dot = screen.getByTestId('dot-dot');

    expect(dot.hasAttribute('data-colored')).toBe(false);
  });
});

describe('opening and closing', () => {
  it('the open dot carries aria-expanded="true"', () => {
    render(<ColourDot {...props({ open: true })} />);

    expect(screen.getByTestId('dot-dot').getAttribute('aria-expanded')).toBe('true');
  });

  it('the open popover carries id="tasks-colour-pop" and data-colour-pop', () => {
    render(<ColourDot {...props({ open: true })} />);

    const pop = screen.getByTestId('dot-pop');

    expect(pop.id).toBe('tasks-colour-pop');
    expect(pop.hasAttribute('data-colour-pop')).toBe(true);
  });

  it('a closed dot carries aria-expanded="false"', () => {
    render(<ColourDot {...props({ open: false })} />);

    expect(screen.getByTestId('dot-dot').getAttribute('aria-expanded')).toBe('false');
  });

  it('pressing a closed dot calls onToggle, never onClose', () => {
    const onToggle = vi.fn();
    const onClose = vi.fn();

    render(<ColourDot {...props({ open: false, onToggle, onClose })} />);
    fireEvent.click(screen.getByTestId('dot-dot'));

    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('pressing the already-open dot calls onClose(true), never onToggle', () => {
    const onToggle = vi.fn();
    const onClose = vi.fn();

    render(<ColourDot {...props({ open: true, onToggle, onClose })} />);
    fireEvent.click(screen.getByTestId('dot-dot'));

    expect(onClose).toHaveBeenCalledWith(true);
    expect(onToggle).not.toHaveBeenCalled();
  });
});

describe('the palette', () => {
  it('draws ten swatches, and the current one is on', () => {
    render(<ColourDot {...props({ open: true, value: { hex: '#3b82f6', colored: true } })} />);

    const swatches = screen.getAllByTestId(/dot-swatch-/);

    expect(swatches).toHaveLength(10);

    const on = screen.getByTestId('dot-swatch-#3b82f6');

    expect(on.getAttribute('aria-pressed')).toBe('true');
  });

  it('a swatch press calls onPick(hex) and then onClose(true)', () => {
    const onPick = vi.fn();
    const onClose = vi.fn();
    const calls: string[] = [];

    render(
      <ColourDot
        {...props({
          open: true,
          onPick: (hex) => {
            calls.push('pick');
            onPick(hex);
          },
          onClose: (restore) => {
            calls.push('close');
            onClose(restore);
          },
        })}
      />
    );

    fireEvent.click(screen.getByTestId('dot-swatch-#ef4444'));

    expect(onPick).toHaveBeenCalledWith('#ef4444');
    expect(onClose).toHaveBeenCalledWith(true);
    expect(calls).toEqual(['pick', 'close']);
  });

  it('renders the renderCustom slot with the custom label', () => {
    render(
      <ColourDot
        {...props({
          open: true,
          renderCustom: (hex, onPick) => (
            <button type="button" aria-label="Custom colour" data-testid="native" onClick={() => onPick(hex)} />
          ),
        })}
      />
    );

    expect(screen.getByTestId('native')).toBeTruthy();
    expect(screen.getByLabelText('Custom colour')).toBeTruthy();
  });

  it('forwards a raw keydown from the dot to onKeyDown', () => {
    const onKeyDown = vi.fn();

    render(<ColourDot {...props({ onKeyDown })} />);
    fireEvent.keyDown(screen.getByTestId('dot-dot'), { key: 'Escape' });

    expect(onKeyDown).toHaveBeenCalledTimes(1);
  });
});

describe('the palette’s stacking', () => {
  it('raises the dot’s own wrapper while the palette is open, and drops it again', () => {
    const { rerender, container } = render(<ColourDot {...props({ open: true })} />);
    const wrap = container.querySelector('[data-testid="dot"]') as HTMLElement;

    // ⚠️ react-native-web gives EVERY `View` `position: relative; z-index: 0`,
    // so without this the name field and the buttons beside the dot are later
    // stacking contexts and take the hit test over the palette.
    expect(wrap.style.zIndex).toBe('30');

    rerender(<ColourDot {...props({ open: false })} />);

    expect((container.querySelector('[data-testid="dot"]') as HTMLElement).style.zIndex).toBe('0');
  });
});

describe('closing off the web (no document listener)', () => {
  it('draws no backdrop on the web — the container\'s listener closes it there', () => {
    renderer.os = 'web';
    render(<ColourDot {...props({ open: true })} />);
    expect(screen.queryByTestId('dot-backdrop')).toBeNull();
  });

  it('closes through its own backdrop on a native renderer', () => {
    renderer.os = 'ios';
    const onClose = vi.fn();
    render(<ColourDot {...props({ open: true, onClose })} />);
    fireEvent.click(screen.getByTestId('dot-backdrop'));
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false);
    renderer.os = 'web';
  });
});
