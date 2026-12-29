import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readSpaceVisits, rememberWebSpaceVisit, syncWebSpaceVisits, forgetWebSpaceVisits } from '../spaceVisits';

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

it('hides and clears offline, retries on sync, and keeps a later visit visible', async () => {
  localStorage.setItem('piju:space-visits:1', JSON.stringify({ '10:7': 1000, '20:8': 2000 }));
  const fetcher = vi.fn().mockRejectedValue(new Error('offline'));
  vi.stubGlobal('fetch', fetcher);
  await forgetWebSpaceVisits(1, ['10:7']);
  expect(readSpaceVisits(1)).toEqual(['20:8']);
  await forgetWebSpaceVisits(1);
  expect(readSpaceVisits(1)).toEqual([]);
  rememberWebSpaceVisit(1, '10:7', 3000);
  expect(readSpaceVisits(1)).toEqual(['10:7']);
  fetcher.mockReset().mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: true })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ account_id: 1, visits: { '10:7': 3000 } }) });
  await syncWebSpaceVisits(1);
  expect(fetcher).toHaveBeenNthCalledWith(2, '/spaces/visits/forget', expect.objectContaining({
    body: JSON.stringify({ visits: { '20:8': 2000, '10:7': 1000 }, account_id: 1 }),
  }));
  expect(readSpaceVisits(1)).toEqual(['10:7']);
  expect(localStorage.getItem('piju:space-visits:1:hidden')).toBe('{}');
});
it('keeps browser visits in order and separate for each account', () => {
  rememberWebSpaceVisit(1, '10:7', 1000);
  rememberWebSpaceVisit(1, '20:7', 2000);
  rememberWebSpaceVisit(1, '10:7', 3000);
  rememberWebSpaceVisit(2, '30:9');
  expect(readSpaceVisits(1)).toEqual(['10:7', '20:7']);
  expect(readSpaceVisits(2)).toEqual(['30:9']);
});
it('tolerates malformed or unavailable browser storage', () => {
  localStorage.setItem('piju:space-visits:1', 'bad');
  expect(readSpaceVisits(1)).toEqual([]);
  localStorage.setItem('piju:space-visits:1', '["10:7",null,42]');
  expect(readSpaceVisits(1)).toEqual(['10:7']);
});

it('retains offline opens, sends only their timestamps and merges the shared list', async () => {
  rememberWebSpaceVisit(1, '10:7', 2000);
  const fetcher = vi.fn().mockRejectedValueOnce(new Error('offline'));
  vi.stubGlobal('fetch', fetcher);
  await syncWebSpaceVisits(1);
  expect(readSpaceVisits(1)).toEqual(['10:7']);
  fetcher.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: true,
    json: async () => ({ account_id: 1, visits: { '20:8': 3000, '10:7': 2000 } }),
  });
  await syncWebSpaceVisits(1);
  expect(fetcher).toHaveBeenNthCalledWith(2, '/spaces/7/visit', expect.objectContaining({ body: JSON.stringify({ at: 2000, account_id: 1 }) }));
  expect(readSpaceVisits(1)).toEqual(['20:8', '10:7']);
  expect(readSpaceVisits(2)).toEqual([]);
  expect(localStorage.getItem('piju:space-visits:1:pending')).toBe('{}');
});

it('keeps a visit made while an older visit is being uploaded', async () => {
  rememberWebSpaceVisit(1, '10:7', 2000);
  let finish!: (value: unknown) => void;
  const fetcher = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ ok: true, json: async () => ({ account_id: 1, visits: { '10:7': 2000, '20:8': 3000 } }) });
  vi.stubGlobal('fetch', fetcher);
  const sync = syncWebSpaceVisits(1);
  rememberWebSpaceVisit(1, '10:7', 4000);
  finish({ ok: true });
  await sync;
  expect(readSpaceVisits(1)).toEqual(['10:7', '20:8']);
  expect(JSON.parse(localStorage.getItem('piju:space-visits:1:pending')!)).toEqual({ '10:7': 4000 });
});

it('ignores an answer belonging to another signed-in account', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ account_id: 2, visits: { '2:99': 3000 } }) }));
  await syncWebSpaceVisits(1);
  expect(readSpaceVisits(1)).toEqual([]);
});

it('imports old browser history once as older than any timestamped visit', async () => {
  localStorage.setItem('piju:space-visits:1', JSON.stringify(['10:7']));
  const fetcher = vi.fn().mockResolvedValueOnce({ ok: true }).mockResolvedValue({ ok: true,
    json: async () => ({ account_id: 1, visits: { '20:8': 3000, '10:7': 0 } }),
  });
  vi.stubGlobal('fetch', fetcher);
  await syncWebSpaceVisits(1);
  expect(fetcher).toHaveBeenNthCalledWith(1, '/spaces/7/visit', expect.objectContaining({ body: JSON.stringify({ at: 0, account_id: 1 }) }));
  expect(readSpaceVisits(1)).toEqual(['20:8', '10:7']);
  await syncWebSpaceVisits(1);
  expect(fetcher).toHaveBeenCalledTimes(3);
});
