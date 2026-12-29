/**
 * Say what a `/system` controller flashed, once, the moment the screen sees
 * it.
 *
 * ⚠️ THIS IS THE WEB HALF OF `RendersSystemScreen::systemScreen()`. Every
 * `/system` screen redirects back to itself after a write — suspend an
 * account, grant a plan, empty the trash from the account itself — and the
 * flash a Blade page used to read from the session arrives here as a plain
 * prop instead: see the trait's own docblock for why
 * `HandleInertiaRequests::share()` refuses to do this on every visit.
 *
 * ⚠️ KEYED ON THE `flash` OBJECT'S OWN IDENTITY, NOT ON `flash?.message`. A
 * fresh `flash` prop only exists on a fresh page load — a redirect after a
 * write, or a first visit — because that is the only time the controller had
 * anything in the session to read. An unrelated re-render of the screen (local
 * state, a sibling prop changing) keeps the SAME object reference and must not
 * say the same sentence twice; keying on the reference is what tells "a new
 * flash arrived" apart from "this component rendered again".
 *
 * ⚠️ `say`, NOT `set` — see `../seams.ts`'s own `flash()` for why: `set`
 * writes to sessionStorage for a document load that an Inertia visit never
 * makes, so a message written that way here would either arrive late on
 * whatever screen the reader visits next, or never at all.
 */

import { useEffect } from 'react';

import { flash as say } from '../seams';

export interface Flash {
  message: string;
  type: string;
}

export function useFlash(flash: Flash | null): void {
  useEffect(() => {
    if (flash === null) return;

    say(flash.message, flash.type === 'error' ? 'danger' : flash.type);
    // ⚠️ THE OBJECT ITSELF IS THE DEPENDENCY, ON PURPOSE — see the docblock.
  }, [flash]);
}
