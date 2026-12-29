import { describe, expect, it, vi } from 'vitest';

import { desktopDriver } from '../sqlite';
import { nativePlatform } from '../native';

describe('desktopDriver', () => {
  it('serialises bound values through the native driver', async () => {
    // If this forwarding disappears, SQL values would be interpolated or silently lost.
    const native = {
      execute: vi.fn().mockResolvedValue([]),
      executeScript: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    };
    const driver = desktopDriver(native);

    await driver.execute('select ? as value', ['safe']);

    expect(native.execute).toHaveBeenCalledWith('select ? as value', ['safe']);
  });

  it('sends a core schema statement and bound values to the profile database', async () => {
    const invoke = vi.fn().mockResolvedValue([]);
    const native = nativePlatform(invoke).database('42');

    await native.execute(
      'insert into cursors (tenant_id, cursor, pulled_at) values (?, ?, ?)',
      [7, 'cursor', 1],
    );

    expect(invoke).toHaveBeenCalledWith('sqlite_execute', {
      profileId: '42',
      sql: 'insert into cursors (tenant_id, cursor, pulled_at) values (?, ?, ?)',
      params: [
        { type: 'integer', value: 7 },
        { type: 'text', value: 'cursor' },
        { type: 'integer', value: 1 },
      ],
    });
  });

  it('sends schema scripts to the profile database', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    const native = nativePlatform(invoke).database('42');

    await native.executeScript('create table cursors (tenant_id integer primary key)');

    expect(invoke).toHaveBeenCalledWith('sqlite_execute_script', {
      profileId: '42',
      sql: 'create table cursors (tenant_id integer primary key)',
    });
  });
});
