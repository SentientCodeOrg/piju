import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { minutesOf } from '@piju/ui/components/app/mine/agendaCalc';
import { useApp } from './state';

/**
 * The reader's minute on `shown` when it is today (else 0), ticking every 60 s (plan §2 #31).
 *
 * ⚠️ THE TICK STOPS WHILE THE APP IS IN THE BACKGROUND and re-reads the moment it is active again:
 * a timer woken every minute for a screen nobody is looking at is a battery bill.
 */
export function useNowMinute(shown: string, today: string): number {
  const app = useApp();
  const [, setTick] = useState(0);

  useEffect(() => {
    if (shown !== today) return undefined;

    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => { if (timer !== undefined) clearInterval(timer); timer = undefined; };
    const start = () => { stop(); timer = setInterval(() => setTick((was) => was + 1), 60_000); };
    const asleep = (state: string | undefined) => state === 'background' || state === 'inactive';

    if (!asleep(AppState.currentState)) start();

    const watch = AppState.addEventListener('change', (next) => {
      if (asleep(next)) { stop(); return; }

      setTick((was) => was + 1);
      start();
    });

    return () => { stop(); watch.remove(); };
  }, [shown, today]);

  return shown === today ? (minutesOf(app.clock.time()) ?? 0) : 0;
}
