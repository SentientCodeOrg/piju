import { describe, expect, it } from 'vitest';

import { toggleTaskItem } from '../edit';

describe('toggleTaskItem', () => {
  it('ticks a plain box and leaves the rest alone', () => {
    const source = '- [ ] one\n- [ ] two';
    expect(toggleTaskItem(source, 1)).toBe('- [ ] one\n- [x] two');
  });

  it('unticks, and [X] counts as ticked', () => {
    expect(toggleTaskItem('- [X] one', 0)).toBe('- [ ] one');
  });

  it('finds a box nested under another item, in document order', () => {
    const source = '- [ ] parent\n  - [ ] child';
    expect(toggleTaskItem(source, 1)).toBe('- [ ] parent\n  - [x] child');
  });

  it('numbers a sibling after a nested box, not before it', () => {
    const source = '- [ ] A\n  - [ ] A1\n- [ ] B';
    expect(toggleTaskItem(source, 2)).toBe('- [ ] A\n  - [ ] A1\n- [x] B');
    expect(toggleTaskItem(source, 1)).toBe('- [ ] A\n  - [x] A1\n- [ ] B');
  });

  it('does not count a box inside a fenced code block', () => {
    const source = '- [ ] real\n```\n- [ ] fake\n```\n- [ ] also real';
    expect(toggleTaskItem(source, 1)).toBe('- [ ] real\n```\n- [ ] fake\n```\n- [x] also real');
  });

  it('finds a box inside a blockquote', () => {
    const source = '> - [ ] quoted';
    expect(toggleTaskItem(source, 0)).toBe('> - [x] quoted');
  });

  it('preserves CRLF line endings', () => {
    const source = '- [ ] one\r\n- [ ] two';
    expect(toggleTaskItem(source, 0)).toBe('- [x] one\r\n- [ ] two');
  });

  // The box pressed is the one parse() drew: the server trims, and so does every count here.
  it('ticks the box every client draws, never a marker-shaped line', () => {
    expect(toggleTaskItem('    - [ ] x\n\n- [ ] y', 0)).toBe('    - [x] x\n\n- [ ] y');
    expect(toggleTaskItem('\t- [ ] a', 0)).toBe('\t- [x] a');
    expect(toggleTaskItem('\n\n    - [ ] a\n- [ ] b', 1)).toBe('\n\n    - [ ] a\n- [x] b');
    // `- [x]` with no words is the characters `[x]`, not a box: the next one still ticks.
    expect(toggleTaskItem('- [x]\n- [ ] a', 0)).toBe('- [x]\n- [x] a');
    // Two markers on one line: the box is the inner item's.
    expect(toggleTaskItem('- - [ ] a', 0)).toBe('- - [x] a');
    // Inside an item's quote, after a tab.
    expect(toggleTaskItem('- a\n  >\t- [x] q', 0)).toBe('- a\n  >\t- [ ] q');
  });

  it('returns null out of range', () => {
    expect(toggleTaskItem('- [ ] one', 1)).toBeNull();
    expect(toggleTaskItem('- [ ] one', -1)).toBeNull();
    expect(toggleTaskItem('no boxes here', 0)).toBeNull();
  });
});
