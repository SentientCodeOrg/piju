import { describe, expect, it } from 'vitest';
import { buildDiagnostics } from '../diagnostics';

describe('diagnostics export', () => {
  it('keeps only typed operational facts, dropping credentials and identifying content', () => {
    const report = buildDiagnostics({ version: '1.2.3', localDataBytes: 4096, syncState: 'idle', lastSuccessfulSync: '2026-09-19T12:00:00.000Z', token: 'secret-token', account: 'reader@example.com', deviceName: 'Private laptop', headers: { Authorization: 'Bearer secret-token' }, error: 'https://host.test?code=private', tasks: ['Private task'] });
    expect(JSON.parse(report)).toEqual({ version: '1.2.3', localDataBytes: 4096, syncState: 'idle', lastSuccessfulSync: '2026-09-19T12:00:00.000Z' });
    for (const secret of ['secret-token', 'reader@', 'Private', 'code=']) expect(report).not.toContain(secret);
  });

  it('does not accept credentials smuggled into allowed string fields', () => {
    expect(JSON.parse(buildDiagnostics({ version: 'Bearer secret', syncState: 'secret', localDataBytes: -1, lastSuccessfulSync: 'secret' }))).toEqual({ version: null, localDataBytes: null, syncState: null, lastSuccessfulSync: null });
  });
});
