import { expect, it } from 'vitest';
import { focusHistory } from '../focusHistory';

it('returns the exact named card, retaining the lens and removing it from skipped cards', () => {
  const first = focusHistory('/focus?task=42&workspace=8', '/focus?skip=42&workspace=8', 42);
  expect(first.previous).toBeNull();
  const next = focusHistory(first.next!, '/focus?skip=42,7&workspace=8', 7);
  const back = new URL(next.previous!, 'https://piju.test');
  expect(back.searchParams.get('task')).toBe('42');
  expect(back.searchParams.get('workspace')).toBe('8');
  expect(back.searchParams.get('skip')).toBe('');
  expect(back.searchParams.has('back')).toBe(false);
  expect(focusHistory(next.next!, null, 9).previous).toContain('task=7');
});

it('bounds history and ignores malformed ids', () => {
  expect(focusHistory('/focus?back=no,-1,0', null, 1).previous).toBeNull();
  const trail = Array.from({ length: 60 }, (_, i) => i + 1).join(',');
  const next = focusHistory(`/focus?back=${trail}`, '/focus?skip=99', 99).next!;
  expect(new URL(next, 'https://piju.test').searchParams.get('back')!.split(',')).toHaveLength(50);
});
