import type { Transport } from '@piju/core/wire/types';
import { TIME_FORMATS, WEEK_STARTS, type TimeFormat, type WeekStart } from '@piju/core/wire/profile';

/** Null is the product default; unsupported explicit languages remain visible as missing keys. */
export const profileLocale = (language: string | null): string => language ?? 'en';

/**
 * What `remember` is handed: the three fields `Pairing` persists offline for
 * a cold, signed-in launch — plan
 * `dev-docs/2026-09-25-week-start-and-time-format.md` §6. `weekStart`/
 * `timeFormat` ride the SAME observed GET/PATCH this file already
 * deduplicates for `locale`, rather than a second watcher.
 */
export interface ProfileRegion {
  locale: string;
  weekStart: WeekStart;
  timeFormat: TimeFormat;
  /** The server's own list; absent on an answer that carries none. */
  languages?: string[];
}

const weekStartOf = (value: unknown): WeekStart =>
  (WEEK_STARTS as readonly unknown[]).includes(value) ? (value as WeekStart) : 'monday';

const timeFormatOf = (value: unknown): TimeFormat =>
  (TIME_FORMATS as readonly unknown[]).includes(value) ? (value as TimeFormat) : 'auto';

/** Observe the existing profile reads and saves; no second request on a profile edit. */
export function withProfileLocale(transport: Transport, remember: (region: ProfileRegion) => Promise<void>): Transport {
  let issued = 0;
  let acceptedRead = 0;
  let acceptedWrite = 0;
  let mutationEpoch = 0;
  let mutationsPending = 0;
  return async (request) => {
    const sequence = ++issued;
    const isProfile = request.path === '/api/v1/profile';
    const mutation = isProfile && request.method !== 'GET';
    if (mutation) { mutationEpoch++; mutationsPending++; }
    const readEpoch = mutationEpoch;
    const readDuringMutation = mutationsPending > 0;
    let response;
    try {
      response = await transport(request);
    } finally {
      if (mutation) { mutationsPending--; mutationEpoch++; }
    }
    if (isProfile && response.status === 200) {
      const body = response.body as {
        profile?: { language?: unknown; week_start?: unknown; time_format?: unknown; languages?: unknown };
      } | null;
      const language = body?.profile?.language;
      // A GET started during a PATCH can return the old value even when it was
      // issued later. Only reads wholly outside mutation windows are authoritative.
      const current = mutation ? sequence >= acceptedWrite
        : !readDuringMutation && readEpoch === mutationEpoch && sequence >= acceptedRead;
      if (current && (language === null || typeof language === 'string')) {
        if (mutation) acceptedWrite = sequence;
        else acceptedRead = sequence;
        // A local preference failure must not turn a successful account save into a failed write.
        await remember({
          locale: profileLocale(language),
          weekStart: weekStartOf(body?.profile?.week_start),
          timeFormat: timeFormatOf(body?.profile?.time_format),
          ...(Array.isArray(body?.profile?.languages) && body.profile.languages.length > 0 && { languages: body.profile.languages.map(String) }),
        }).catch(() => undefined);
      }
    }
    return response;
  };
}
