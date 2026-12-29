import { useEffect, useState } from 'react';
import { fieldDisplay } from '@piju/ui/components/app/mine/fieldDisplay';
import { dueLabel, type DueLabel } from '../../seams';
import { t } from '../../t';
import { loadDueLabel } from '../schedule/load';

/** The page's reader day, not the browser's time zone, anchors relative dates. */
export function useMineFieldDisplay(readerNow: string) {
  const [words, setWords] = useState<DueLabel | undefined>(() => dueLabel());

  useEffect(() => {
    let active = true;
    void loadDueLabel().then((loaded) => {
      if (active) setWords(loaded);
    }).catch(() => {
      // A missing drawer chunk leaves the raw date readable until reload.
    });
    return () => { active = false; };
  }, []);

  const today = new Date(`${readerNow.slice(0, 10)}T00:00:00`);
  return (type: string | undefined, raw: string | null | undefined, colours?: Readonly<Record<string, string>>) =>
    fieldDisplay(type, raw, colours, {
      yes: t('field_yes'),
      no: t('field_no'),
      date: (value) => words?.label(value, (key) => t(key), today) ?? '',
    });
}
