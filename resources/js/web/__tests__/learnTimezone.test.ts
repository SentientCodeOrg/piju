import { afterEach, describe, expect, it, vi } from 'vitest';

import { installTimezone } from '../learnTimezone';

afterEach(() => {
  delete (window as Window & { TASKS_TIMEZONE_UNKNOWN?: boolean; __tasksTimezoneSent?: boolean }).TASKS_TIMEZONE_UNKNOWN;
  delete (window as Window & { __tasksTimezoneSent?: boolean }).__tasksTimezoneSent;
});

describe('installTimezone', () => {
  it('posts the browser timezone exactly once when the server says the saved timezone is empty', () => {
    const fetcher = vi.fn().mockResolvedValue(new Response());
    (window as Window & { TASKS_TIMEZONE_UNKNOWN?: boolean }).TASKS_TIMEZONE_UNKNOWN = true;

    installTimezone({ host: window, fetcher, timezone: () => 'Europe/Rome' });
    installTimezone({ host: window, fetcher, timezone: () => 'Europe/Rome' });

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith('/account/timezone', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ timezone: 'Europe/Rome' }),
    });
  });
});
