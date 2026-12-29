import { describe, expect, it } from 'vitest';

import { groupHeading } from '../mine-group-heading';

describe('groupHeading', () => {
  it('words the stamp, creator and due buckets in the reader\'s language, not core\'s English placeholder', () => {
    expect(groupHeading({ key: 'created:yesterday', label: 'Yesterday' }, 'created', 'it')).not.toBe('Yesterday');
    expect(groupHeading({ key: 'completed:none', label: 'Not finished' }, 'completed', 'it')).not.toBe('Not finished');
    expect(groupHeading({ key: 'creator:none', label: 'Unknown' }, 'creator', 'it')).not.toBe('Unknown');
  });

  it('keeps English as English and a data name as itself', () => {
    expect(groupHeading({ key: 'modified:older', label: 'Older' }, 'modified', 'en')).toBe('Older');
    expect(groupHeading({ key: 'space:3', label: 'Marketing' }, 'space', 'it')).toBe('Marketing');
  });
});
