/**
 * The root font-size ratio the "text size" appearance setting put in force —
 * `getComputedStyle(document.documentElement).fontSize / 16`, re-read
 * whenever `data-text-size` changes. Tier A has no DOM to read this itself
 * (`agendaCalc.ts`'s `briefMinutes()`/`headMinutes()`/`isBrief()`/`isSnug()`
 * take it as a plain number for exactly that reason); this is the one
 * web-only place it is measured.
 *
 * ⚠️ A `MutationObserver`, NOT A RE-READ ON EVERY RENDER. The attribute
 * changes only on a save or a live preview from the appearance tab —
 * `settings/answers.ts`'s `dressShellPalette()` and `settings/
 * appearancePreview.ts`'s `wear()` are the only two writers — so a plain
 * `useState` seeded from one measurement, corrected only when the attribute
 * itself moves, is far cheaper than reading `getComputedStyle` on a
 * schedule or on every render.
 */

import { useEffect, useState } from 'react';

function measure(): number {
  if (typeof document === 'undefined') return 1;

  const px = parseFloat(getComputedStyle(document.documentElement).fontSize);

  return isFinite(px) && px > 0 ? px / 16 : 1;
}

export function useRootTextScale(): number {
  const [scale, setScale] = useState<number>(measure);

  useEffect(() => {
    const observer = new MutationObserver(() => setScale(measure()));

    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-text-size'] });

    return () => observer.disconnect();
  }, []);

  return scale;
}
