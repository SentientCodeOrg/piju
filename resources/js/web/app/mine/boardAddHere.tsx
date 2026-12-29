/**
 * A board column's own context menu — right-click the empty area of a
 * SECTION column (never a card, never a fixed/assigned column) opens
 * "+ Add task here", `board.blade.php`'s own gesture. Shared by the web's
 * `BoardHost.tsx` and the desktop's `MineBoard.tsx` (3b of
 * `dev-docs/2026-09-23-desktop-board-views.md`'s Tier A reuse): both trees
 * render the same `MineBoardView`/`MineBoardColumn` (`@piju/ui`), so the
 * `data-mine-board-column` / `data-lane-key` / `data-tasks-dropzone` markers
 * this listens for exist identically in both DOMs.
 *
 * `label` and `onAdd` are the caller's own — this file calls neither `t()`
 * nor a composer directly, so it carries no assumption about which
 * translator or which "open the composer" a host has.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Pressable, Text, View } from '@piju/ui';
import { useTokens } from '@piju/ui/tokens';

export interface MineBoardAddHereState { key: string; x: number; y: number }

/** `enabled`: `page.canEdit && isSectionGrouping` — a board that cannot arrange draws no dropzone to right-click at all. */
export function useMineBoardAddHere(enabled: boolean): { addHere: MineBoardAddHereState | null; close(): void } {
  const [addHere, setAddHere] = useState<MineBoardAddHereState | null>(null);
  useEffect(() => {
    if (!enabled) { setAddHere(null); return; }
    const open = (event: MouseEvent): void => {
      const target = event.target;
      if (!(target instanceof Element) || target.closest('[data-task-id], input, button, a, [role="button"]')) return;
      const zone = target.closest('[data-tasks-dropzone]');
      const column = zone?.closest('[data-mine-board-column]');
      if (!column) return;
      event.preventDefault();
      event.stopPropagation();
      setAddHere({ key: column.getAttribute('data-lane-key') ?? '', x: Math.max(8, Math.min(event.clientX, window.innerWidth - 230)), y: Math.max(8, Math.min(event.clientY, window.innerHeight - 64)) });
    };
    const close = (event: Event): void => {
      if (event.target instanceof Element && event.target.closest('[data-mine-board-add-here]')) return;
      setAddHere(null);
    };
    const key = (event: KeyboardEvent): void => { if (event.key === 'Escape') setAddHere(null); };
    document.addEventListener('contextmenu', open, true);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('contextmenu', open, true);
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', key);
    };
  }, [enabled]);
  return { addHere, close: () => setAddHere(null) };
}

/** The popup itself, portalled to `document.body` as the web's own always was. */
export function MineBoardAddHereMenu({ at, label, icon, onAdd }: {
  at: MineBoardAddHereState; label: string; icon(glyph: string): ReactNode; onAdd(laneKey: string): void;
}): ReactNode {
  const tokens = useTokens();
  return createPortal(
    <View dataSet={{ mineBoardAddHere: '' }} style={{ position: 'absolute', top: at.y, left: at.x, zIndex: 10000, padding: 6, borderRadius: 12, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.line }}>
      <Pressable role="menuitem" onPress={() => onAdd(at.key)} style={{ padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 8, backgroundColor: tokens['surface-2'] }}>
        <Text style={{ color: tokens.muted }} aria-hidden>{icon('fas fa-plus')}</Text>
        <Text style={{ color: tokens.ink }}>{label}</Text>
      </Pressable>
    </View>,
    document.body
  );
}
