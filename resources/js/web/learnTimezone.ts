interface TimezoneWindow extends Window {
  TASKS_TIMEZONE_UNKNOWN?: boolean;
  __tasksTimezoneSent?: boolean;
}

interface TimezoneOptions {
  host?: TimezoneWindow;
  fetcher?: typeof fetch;
  timezone?: () => string;
}

function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
}

/** Fill a missing saved timezone once, without replacing a person's choice. */
export function installTimezone(options: TimezoneOptions = {}): void {
  const host: TimezoneWindow = options.host ?? window;
  if (host.TASKS_TIMEZONE_UNKNOWN !== true || host.__tasksTimezoneSent === true) return;

  const timezone = (options.timezone ?? browserTimezone)();
  if (timezone === '') return;

  host.__tasksTimezoneSent = true;
  void (options.fetcher ?? fetch)('/account/timezone', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ timezone }),
  }).catch(() => undefined);
}

if (typeof window !== 'undefined') installTimezone();
