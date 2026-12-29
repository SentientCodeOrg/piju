import { describe, expect, it } from 'vitest';

import { openSqlite } from '../sqlite';

describe('the SQLite OPFS capability boundary', () => {
  it('does not pretend an unavailable OPFS filesystem is durable storage', async () => {
    await expect(openSqlite('commands-17')).rejects.toMatchObject({
      code: 'opfs-unavailable',
    });
  });
});
