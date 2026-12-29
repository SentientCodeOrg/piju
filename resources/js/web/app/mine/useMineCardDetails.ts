/**
 * What a board card says besides its title — the Tier B port of
 * `detail-picker.js`'s shared protocol (373 lines) plus the board-specific
 * glue `board-view.js` (69 lines, read whole) adds on top, for `/mine`'s
 * board (stage 3, batch C — the column chrome).
 *
 * ⚠️ THE DETAILS ARE ALREADY IN THE MARKUP, and this hook never renders a
 * card. `card.blade.php` writes every fact unconditionally
 * (`data-fact="due|assignee|labels|priority|fields"`, `.is-empty` for "no
 * answer") and CSS alone hides one, keyed off `data-details` on
 * `.tasks-board-scope` in vanilla (`app.css:689-695`). So THIS hook does the
 * one thing `detail-picker.js`'s own `redraw()` does: mutate that ONE
 * attribute, directly, on the live DOM node — never re-render a card, never
 * round-trip for a toggle (`board.blade.php:286-291`,
 * `detail-choices.blade.php:12-15`).
 *
 * ⚠️⚠️ THE SELECTOR IS `[data-mine-board-scope]`, NOT `.tasks-board-scope` —
 * CHECKED AGAINST BATCH A'S OWN FILE, NOT ASSUMED. `MineBoardView.tsx`'s own
 * docblock (`MineCard.tsx`'s too) says why Tier A cannot draw the vanilla
 * class at all: "`packages/ui/primitives.tsx`'s `ViewProps`/`PressableProps`/
 * `TextProps` expose no `className` prop of any kind… nothing this batch owns
 * can make [the existing `app.css` rules] match a single node this batch
 * renders." What it draws instead, on its own `<ScrollView>`
 * (`MineBoardView.tsx:264-273`), is `dataSet={{ mineBoardScope: '', details:
 * …, detailsOther: …, menuOffers: … }}` — react-native-web's own `dataSet` →
 * `data-` + kebab-case rule (`packages/ui/primitives.tsx:104-105`), so that
 * reaches the DOM as `data-mine-board-scope=""`. This hook queries for THAT
 * attribute, which `MineBoardView`/`MineBoardColumn`/`MineCard` (batch A,
 * Tier A) are what FIRST paint, along with every card's facts, from
 * `page.cardDetails` — this hook only takes over the one `data-details`
 * attribute afterwards, on this reader's own screen, through
 * `document.querySelector(SCOPE_SELECTOR)`. A Tier B file is exactly where
 * that query is allowed to live (`resources/js/ui/` is not;
 * `TierAStaysPortableTest` refuses the literal `document.` there).
 *
 * ⚠️ AND THE STYLESHEET SIDE OF THAT ATTRIBUTE IS LIVE — FIXED, R7, STAGE 3'S
 * SECOND FIX ROUND. This paragraph used to call it "A CONFIRMED, STILL-OPEN
 * GAP… until that CSS rule exists, nothing on screen reads it," restated from
 * `MineCard.tsx`'s own (equally stale) docblock. Flatly false by the time
 * this correction was written: `app.css:728-733` carries exactly the
 * `[data-mine-board-scope]`-keyed rule that paragraph said did not exist —
 * `[data-mine-board-scope]:not([data-details~="due"]) [data-fact="due"], …
 * { display: none !important; }`, one selector per detail, immediately below
 * the class-keyed block those same five facts already had for the vanilla
 * card. This hook keeps `data-details` correct and instant, exactly as
 * before; what changed is only that the CSS reading it back is no longer
 * missing.
 *
 * ⚠️ `chosen` / `other` — THIS SCREEN'S OWN SWITCHES VS. WHAT IT CANNOT
 * OFFER. `page.cardDetails` is this reader's WHOLE stored row
 * (`DetailPreference::canonical()`'s output, catalogue order) and may name a
 * detail `page.cardDetailChoices` does not draw a switch for — on `/mine`,
 * `assignee`, chosen on a real board and carried here untouched
 * (`detail-picker.js:80-96`'s own `others()`). Split ONCE, at mount, into
 * `chosen` (this screen's own switches, toggled by `onToggle`) and `other`
 * (posted back unchanged, forever) — CSS's `~=` matching does not care about
 * word order, so `chosen.concat(other)` need not reproduce `cardDetails`'s
 * own catalogue order for the DOM attribute to work, only for the POST body
 * to carry every key exactly once. `other` is re-derived only if
 * `cardDetailChoices` ever genuinely changes (see the hook's own body) —
 * unreachable on `/mine`, where it is a page-wide constant, but not assumed.
 *
 * ⚠️ EVERY WRITE IS WHOLE-STATE — `POST /preferences/board` carries `chosen
 * + other`, never `chosen` alone (`detail-picker.js:204-209`: "a row is one
 * admin's whole answer, so posting a subset could not tell 'I turned them
 * all off' from 'I did not mention them'"). A control posting only its own
 * switches would delete the other screen's choice
 * (`detail-picker.js:80-84`).
 *
 * ⚠️ DEBOUNCE 250 MS, FLUSH ON `pagehide`, `keepalive: true` —
 * `detail-picker.js:230-286`. `SETTLE_MS` below is the same 250.
 * `pagehide`, never `unload`: it fires for a real navigation AND for a tab a
 * phone is freezing, and does not stop the page being cached.
 *
 * ⚠️ `keepalive: true` IS SENT ON BOTH FLUSHES — `pagehide` AND UNMOUNT —
 * FIXED 2026-09-10, STAGE 3'S FIX ROUND (C6). This paragraph used to record a
 * disclosed gap ("`post()` has no `keepalive` parameter today"); that is no
 * longer true. `resources/js/web/write.ts`'s `post()` gained a fourth,
 * optional `keepalive` parameter the same day (its own docblock, added
 * beside `extraHeaders` for this exact caller — "work surfaces page 11 stage
 * 3"), so `flushNow()` below passes `true` as that argument on every call,
 * matching `detail-picker.js:278`'s own `save(options.endpoint, wanted(),
 * true)`. `detail-picker.js:261-264` says what the flag buys: *"WITHOUT THIS
 * THE DEBOUNCE EATS THE CHOICE… throwing a switch and pressing one inside
 * SETTLE_MS would unload the page with the save still queued and nothing to
 * show for it."* Sending it from the UNMOUNT flush too, not only `pagehide`,
 * costs nothing — the flag only changes what happens if the DOCUMENT is torn
 * down mid-request, which an in-SPA unmount never does — and keeps one flush
 * function rather than two call sites differing by a boolean neither this
 * file nor its caller has a reason to compute separately.
 *
 * ⚠️ `useMineColumns.ts` STILL CARRIES THE OLD CLAIM — not this file's to
 * fix (out of this batch's ownership) but worth naming so it is not mistaken
 * for a second instance of the same bug: that hook's own fire-and-forget
 * `save()` was already a deliberate, disclosed trade-off ("nothing there is
 * timing-sensitive"), not a half-finished fix like this one was.
 *
 * ⚠️ THIS HOOK ALSO FLUSHES ON ITS OWN UNMOUNT — SOMETHING VANILLA NEVER
 * NEEDED TO. Every Blade view was its own full document, so leaving the
 * board for the list WAS a real navigation and DID fire `pagehide`. An
 * Inertia visit from Board to List (or to any other screen) inside this
 * React app unmounts this hook WITHOUT the document ever unloading —
 * `pagehide` never fires for it. Without an unmount flush, a debounced save
 * queued less than 250 ms before an in-SPA view switch would be silently
 * dropped, a regression `detail-picker.js` structurally could not have had.
 * The unmount flush does not NEED `keepalive` (the document is not going
 * away, so the browser has no reason to abort the request) — it gets `true`
 * anyway, because both paths run through the one `flushNow()` below and a
 * flag that is harmless where it is unnecessary is not worth a second
 * function to omit it.
 *
 * ⚠️ "SAVE FOR EVERYONE" POSTS `chosen` ALONE, NEVER `wanted()` —
 * `detail-picker.js:291-345`'s own words: "Row 0 is not this reader's
 * state… would let a superadmin on My tasks set an ASSIGNEE default … from a
 * panel that never showed them a switch for it." (Vanilla's words: the row is
 * now a workspace's default, set by its admins — the rule is unchanged.)
 * Captured BEFORE
 * `confirmThen`'s dialog resolves, off the SAME ref `wanted()` reads, so a
 * switch flipped while the dialog is open is never silently included.
 *
 * ⚠️ UNREACHABLE ON `/mine` TODAY, BUILT ANYWAY — `props.ts`'s own
 * `MineBoardProps.canSetDefault: false` (the literal type, not merely the
 * runtime value: `MyTasksController.php:481-484` guarantees it). This hook
 * still gates and wires the "everyone" branch in full, because the ONLY
 * thing that makes it unreachable here is the `canSetDefault`/`everyone`
 * VALUES this specific page passes in — the same hook, called from a real
 * board's chrome (page 12), would exercise it. Say so, do not delete it.
 */

import { detailScopeValue } from './detailFields';
import { useEffect, useRef, useState } from 'react';

import { confirmThen, flash } from '../../seams';
import { t } from '../../t';
import { post } from '../../write';
import type { MineCardDetailEveryone } from './props';

/** How long to wait for the reader to stop throwing switches — `detail-picker.js`'s own `SETTLE_MS`. */
const SETTLE_MS = 250;

/**
 * The DOM contract every board card's fact is read against.
 *
 * ⚠️ NOT `.tasks-board-scope` — `board-view.js:17`'s own vanilla selector,
 * but vanilla is not what is on screen here. `MineBoardView.tsx` (batch A,
 * Tier A) cannot draw that class at all (`ViewProps`/`PressableProps` carry
 * no `className`) and draws `dataSet={{ mineBoardScope: '' }}` on its scroll
 * container instead, which react-native-web turns into
 * `data-mine-board-scope=""` — checked against that file directly, not
 * assumed. See this file's own top docblock.
 */
const SCOPE_SELECTOR = '[data-mine-board-scope]';

export interface UseMineCardDetailsOptions {
  /** `page.cardDetailChoices` — which details THIS screen offers, in draw order. On `/mine`: `DETAILS_ACROSS_SPACES`, no `assignee`. */
  cardDetailChoices: readonly string[];
  /** `page.cardDetails` — this reader's whole stored row, which may name a detail beyond `cardDetailChoices` (see this file's own top docblock on `other`). */
  cardDetails: readonly string[];
  /** `page.canSetDefault`. Typed as a plain `boolean` (not the `false` literal `MineBoardProps` carries on `/mine`) so this hook is reusable, unchanged, by a real board's chrome. */
  canSetDefault: boolean;
  /** `chrome.details.everyone` — `null` unless `canSetDefault`. */
  everyone: MineCardDetailEveryone | null;
}

export interface UseMineCardDetailsResult {
  /** Whether this screen's own switch for `key` is on right now. */
  wanted: () => string[];
  isChecked: (key: string) => boolean;
  /** Flip one of THIS screen's own switches — a no-op for any key not in `cardDetailChoices`. Redraws the scope's `data-details` synchronously and (re)starts the debounce. */
  onToggle: (key: string) => void;
  /**
   * THIS SCREEN'S OWN HALF of the toolbar button's lit state — "something
   * this screen offers is currently hidden", compared against
   * `cardDetailChoices`, never the catalogue
   * (`board-view.js:36-40`/`board-menu.blade.php`'s own `$cardHiding` rule).
   * `useMineLanes().canHideAnother`-adjacent state is the OTHER half (any
   * column put away); composing `isOn || anyLaneHidden` into one boolean for
   * `MineBoardDetails`'s trigger is the caller's job (`BoardHost.tsx`), not
   * either hook's — see `board-lanes.js:264-274`'s own note on why vanilla
   * needed a same-tick race to combine what two React hooks can simply both
   * answer on the one render that matters.
   */
  isOn: boolean;
  /**
   * The "Save for everyone" block, or `null` when this screen does not draw
   * one (`canSetDefault` false, or `everyone` absent). `sentence` is LIVE —
   * it updates after a successful save, mirroring `retell()`
   * (`detail-picker.js:114-135`); `onSave` opens the confirm dialog and,
   * on agreement, posts and updates `sentence`.
   */
  everyone: { sentence: string; button: string; onSave: () => void } | null;
}

/**
 * `detail-picker.js:114-135`'s own `retell()` — the sentence a reader who
 * has never chosen gets, rebuilt for a just-saved set of details. `:what` is
 * replaced once, matching vanilla's own single `.replace()` (the template
 * carries the token exactly once).
 */
export function retell(everyone: MineCardDetailEveryone, details: readonly string[]): string {
  const said = details
    .map((detail) => everyone.names[detail] ?? detail)
    .join(', ');

  return everyone.template.replace(':what', said === '' ? everyone.none : said);
}

export interface UseMineDetailsEveryoneOptions {
  /** `/preferences/board/default`, `/preferences/calendar/default`, … */
  endpoint: string;
  /**
   * Built fresh at press time, BEFORE the confirm dialog opens — "READ
   * BEFORE THE QUESTION" (this file's own top docblock): a switch flipped
   * while the dialog is open must not become part of what the reader agreed
   * to. Every caller's body carries its own `details`, which is also what
   * `retell()` names on success — the board's is `{ details }` alone, the
   * calendar's also carries `mode`/`span` (`mineCalendarDetailsPayload()`).
   */
  buildBody: () => { details: readonly string[] } & Record<string, unknown>;
  /** `chrome.details.everyone` — already `null` server-side unless `canSetDefault`. */
  everyone: MineCardDetailEveryone | null;
}

export interface UseMineDetailsEveryoneResult {
  sentence: string;
  button: string;
  onSave: () => void;
}

/**
 * The board's own "Save for everyone" block (below), extracted so the
 * calendar's toolbar-popovers step (dev-docs/2026-09-26-toolbar-popovers.md,
 * decision C) can reuse it rather than fork it — "ported, not filed", the
 * owner's own words for this exact gap. Behaviour for every existing caller
 * (the board, through `useMineCardDetails` below) is unchanged.
 */
export function useMineDetailsEveryone(options: UseMineDetailsEveryoneOptions): UseMineDetailsEveryoneResult | null {
  const { endpoint, buildBody, everyone } = options;

  const [sentence, setSentence] = useState<string>(() => everyone?.sentence ?? '');

  if (everyone === null) {
    return null;
  }

  return {
    sentence,
    button: everyone.button,
    onSave: (): void => {
      // ⚠️ READ BEFORE THE QUESTION — see this function's own top docblock.
      // `space_id` names the board whose WORKSPACE the default is for; the
      // server reads the tenant off that space, never off the body.
      const body = { ...buildBody(), space_id: everyone.spaceId };

      confirmThen({
        title: t('confirm_for_everyone'),
        confirm: t('confirm_for_everyone_go'),
        // Not `danger` — this overwrites nobody's own choice, only the
        // default an admin who never chose falls back to.
        icon: 'fa-users',
        onConfirm: (): void => {
          void post(endpoint, body).then((result) => {
            if (result.kind === 'refused') {
              flash(result.error ?? t('save_failed'), 'danger');

              return;
            }

            if (result.kind === 'ok') {
              flash(t('saved_for_everyone'), 'success');
              setSentence(retell(everyone, body.details));
            }
          });
        },
      });
    },
  };
}

export function useMineCardDetails(options: UseMineCardDetailsOptions): UseMineCardDetailsResult {
  const { cardDetailChoices, cardDetails, canSetDefault, everyone } = options;

  // ⚠️ SPLIT ONCE, AT MOUNT — see this file's own top docblock on why `other`
  // is frozen rather than re-derived every render.
  const [chosen, setChosenState] = useState<string[]>(() => cardDetails.filter((detail) => cardDetailChoices.includes(detail)));
  const [other] = useState<string[]>(() => cardDetails.filter((detail) => !cardDetailChoices.includes(detail)));

  // ⚠️ MIRRORED IN A REF, SYNCHRONOUSLY, ALONGSIDE EVERY `setChosenState` —
  // the debounced save and the `pagehide`/unmount flush all fire OUTSIDE the
  // render that queued them, sometimes after several more toggles; reading a
  // closed-over `chosen` there would replay whatever set of switches existed
  // at the moment `onToggle` was CALLED, not the latest one — "a React effect
  // cleanup that drops keepalive loses late toggles" is this exact class of
  // bug, one level up. `useMineSections.ts`'s own `orderRef`/`takeOrder`
  // pairing is the identical pattern, for the identical reason.
  const chosenRef = useRef(chosen);

  function setChosen(next: string[]): void {
    chosenRef.current = next;
    setChosenState(next);
  }

  /** `detail-picker.js:179-181`'s own `wanted()` — always read fresh, never captured. */
  function wanted(): string[] {
    return chosenRef.current.concat(other);
  }

  /** `detail-picker.js:217-225`'s own `redraw()`. */
  function redraw(): void {
    const scope = document.querySelector(SCOPE_SELECTOR);

    if (scope !== null) {
      scope.setAttribute('data-details', detailScopeValue(wanted()));
    }
  }

  const pendingRef = useRef<number | null>(null);

  /** Send whatever is queued, now — `detail-picker.js:270-281`'s own `flush()`. A no-op with nothing pending, which is also what makes this safe to call from an unmount that never had anything to send. */
  function flushNow(): void {
    if (pendingRef.current === null) {
      return;
    }

    window.clearTimeout(pendingRef.current);
    pendingRef.current = null;

    // `keepalive: true` — see this file's own top docblock ("`keepalive:
    // true` IS SENT ON BOTH FLUSHES"). No `extraHeaders` to carry, hence the
    // explicit `undefined` in that slot. `post()` never rejects, so there is
    // nothing for a `.catch()` to do.
    void post('/preferences/board', { details: wanted() }, undefined, true);
  }

  function scheduleSave(): void {
    if (pendingRef.current !== null) {
      window.clearTimeout(pendingRef.current);
    }

    pendingRef.current = window.setTimeout(() => {
      pendingRef.current = null;
      void post('/preferences/board', { details: wanted() });
    }, SETTLE_MS);
  }

  useEffect(() => {
    window.addEventListener('pagehide', flushNow);

    return () => {
      window.removeEventListener('pagehide', flushNow);
      // ⚠️ THE UNMOUNT FLUSH — see this file's own top docblock on why this
      // is NEW relative to vanilla rather than a redundant safety net.
      flushNow();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- bound once; `flushNow` closes over refs/state that are always read fresh through them, never over a stale `chosen`/`other`.
  }, []);

  function onToggle(key: string): void {
    if (!cardDetailChoices.includes(key)) {
      return;
    }

    const next = chosenRef.current.includes(key)
      ? chosenRef.current.filter((existing) => existing !== key)
      : chosenRef.current.concat([key]);

    setChosen(next);
    redraw();
    scheduleSave();
  }

  const isChecked = (key: string): boolean => chosen.includes(key);

  // `board-view.js:36-40`'s own rule: against `cardDetailChoices`, never the
  // catalogue.
  const isOn = cardDetailChoices.some((key) => !chosen.includes(key));

  // ⚠️ EXTRACTED — `useMineDetailsEveryone()` above is this exact block,
  // pulled out so the calendar's toolbar-popovers step can reuse it rather
  // than fork it (this file's own top docblock, "SAVE FOR EVERYONE"). Board
  // behaviour is unchanged: same endpoint, same `{ details: chosen }` body
  // (never `wanted()`), same "read before the question" ordering.
  const everyoneResult = useMineDetailsEveryone({
    endpoint: '/preferences/board/default',
    buildBody: () => ({ details: chosenRef.current.slice() }),
    everyone: canSetDefault ? everyone : null,
  });

  return { wanted, isChecked, onToggle, isOn, everyone: everyoneResult };
}
