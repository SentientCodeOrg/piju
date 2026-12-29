/**
 * The overlay around `BlockRepeatDialog` — the portal, the fixed backdrop,
 * `role="dialog"` + `aria-modal`, the focus trap, Escape, the backdrop
 * press, the body scroll lock, the `inert` sweep, the `t()` calls that
 * resolve every sentence this dialog is drawn with, and the
 * `document.documentElement.lang` read behind the seven weekday discs.
 * `ConfirmDialogHost.tsx` is the template for the overlay mechanics;
 * `PromptDialogHost.tsx` is the template for using `OVERLAY_ATTR` rather
 * than a bespoke `data-piju-*` marker. This file's own docblock states only
 * where block-repeat's shape differs from both.
 *
 * ⚠️ MOUNTED BY `Shell.tsx`, ONCE, SINCE 2026-09-17, AND FED ITS `labels` BY
 * `App\Services\Chrome::dialogs()` — phase 8 part 2b round 4a, in the same
 * change that deleted `resources/js/app/block-repeat.js` and
 * `@include('app.partials.block-repeat')`. The prop rides on the shared
 * `chrome` prop rather than on the three screens that open this editor, for
 * the reason the Blade include sat in the layout: "a window included per
 * surface is a window the third surface would have forgotten". The tests
 * below still render this host explicitly with a `labels` prop of their own —
 * `Shell.test.tsx` owns the mount and the threading of the prop, so a test
 * here that went through `Shell` would be asserting two things at once.
 *
 * ⚠️ `ask` IS PUBLISHED ONLY WHILE `labels !== null` — `blockRepeatStore.ts`'s
 * own `publishBlockRepeatAsk()`, called here in an effect keyed on `labels`.
 * This is the "new fact" behind `block-repeat.js`'s old DOM guard (see that
 * store's own top docblock): a page whose Inertia props carry no
 * `BlockRepeatChrome::labels()` bundle answers exactly as a page with no
 * `#tasks-block-repeat-modal` markup did — `web/menu/row.ts`'s own
 * `!!(window.TasksBlockRepeat && window.TasksBlockRepeat.ask)` guard draws
 * no editor row for it, unchanged.
 *
 * ⚠️ NO BROWSER FALLBACK, UNLIKE `ConfirmDialogHost.tsx`/`PromptDialogHost.tsx`'s
 * OWN STORES. `blockRepeatStore.ts`'s `askBlockRepeat` has no
 * `listeners.size === 0` branch to fall back with, because there is nothing
 * to fall back TO — `block-repeat.js:440-448`'s own reason: four fields is
 * not a shape `confirm()`/`prompt()` has. With `ask` absent from the window
 * whenever `labels === null` (see the point above), `web/menu/row.ts` never
 * reaches this file's logic at all in that case — there is no degraded path
 * to build here, unlike those two hosts' own fallback plumbing.
 *
 * ⚠️ THE INITIAL-FOCUS/TAB-TRAP EFFECT DEPENDS ON `isOpen` ALONE, NEVER ON
 * `pending` ITSELF — the one deliberate divergence from
 * `ConfirmDialogHost.tsx`'s own point 10, which DOES depend on `pending`
 * (safe there, because a confirm's `pending.options` never changes shape
 * after `askConfirm()` creates it). `blockRepeatStore.ts`'s own `pending` is
 * REASSIGNED on every field edit — the frequency, the interval, the
 * weekday set, the end date, even the error key — so depending on it here
 * would steal focus back to the frequency field on every keystroke the
 * reader made in the interval box. `isOpen` (`pending !== null`) only flips
 * on a NEW ask or an answer, which is the one moment focus should move.
 *
 * ⚠️ TWO THINGS TIER A CANNOT HOLD ARE BUILT HERE AND HANDED DOWN: the real
 * `<input type="date">` for the "Until" slot, carrying the "never" hint as a
 * `title` (see `endsOnPicker` below — `SchedulePickerHost.tsx` and
 * `TaskSchedule.ts` both already fill the identical slot the identical way),
 * and `overlayInert.ts`'s own `openOverlay` as the frequency list's
 * registrar, so an open list answers Escape before this dialog does instead
 * of letting one keystroke throw away the whole draft.
 *
 * ⚠️ FOCUS OPENS ON THE FREQUENCY FIELD, THE FIRST CONTROL IN THE FORM —
 * `PromptDialog.tsx`'s own rule restated ("always the field, never a
 * button"): there is no `tone` here to pick a button by (`ConfirmDialogHost
 * .tsx`'s own point 10), and the frequency is the first thing a reader would
 * want to change on an already-existing series they are editing.
 *
 * ⚠️ LAYER 1240 — the same layer `PromptDialogHost.tsx` and
 * `DeleteDialogHost.tsx` both already sit at. `DeleteDialogHost.tsx`'s own
 * docblock is the argument, restated for a third dialog at the identical
 * number: none of this product's own top-level dialogs open on top of each
 * other today, so the relative order between the three is not load-bearing
 * — staying at 1240 is simply not claiming a layer already spoken for, and
 * staying clear of `ConfirmDialogHost.tsx`'s own 1250 and this product's
 * ceiling, 1200.
 *
 * ⚠️ ESCAPE IS BOUND ON `window`, IN CAPTURE — AND THE OVERLAY STACK, NOT
 * THAT TARGET, DECIDES WHETHER THIS DIALOG ANSWERS IT. `window` is the one
 * target no `document`-capture host can register ahead of on the capture
 * path, which is why the listener stays there. It is NOT, as this docblock
 * used to say, what makes this host un-preemptable: the chrome's four other
 * dialog hosts are bound on that same `window`, and `stopPropagation()` never
 * stopped a sibling listener on its own target — with two dialogs open, both
 * handlers ran and one Escape closed both. `overlayInert.ts`'s
 * `openOverlay()` decides by stack position now: this host answers only while
 * it holds the top. See `ConfirmDialogHost.tsx`'s own docblock for the full
 * account, including why `stopImmediatePropagation()` alone would have closed
 * the OLDEST dialog rather than this one.
 */

import { usePage } from '@inertiajs/react';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

import { BlockRepeatDialog } from '@piju/ui/components/app/BlockRepeatDialog';
import type { BlockRepeatLabels } from '@piju/ui/components/app/blockRepeatSpec';

import { t } from '../t';
import {
  FREQUENCIES,
  cancelBlockRepeat,
  publishBlockRepeatAsk,
  readBlockRepeatAnswered,
  readPendingBlockRepeat,
  setBlockRepeatEnds,
  setBlockRepeatFrequency,
  setBlockRepeatInterval,
  submitBlockRepeat,
  subscribeBlockRepeat,
  toggleBlockRepeatWeekday,
  weekdayName,
  type PendingBlockRepeat,
} from './blockRepeatStore';
import { OVERLAY_ATTR, openOverlay, releaseInert, sweepInert } from './overlayInert';

/** See this file's own top docblock. */
const LAYER = 1240;

/** One dialog at a time (`blockRepeatStore.ts`'s own rule), so a fixed id is safe. */
const TITLE_ID = 'piju-block-repeat-title';

const TEST_ID = 'piju-block-repeat';

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])';

function usePendingBlockRepeat(): PendingBlockRepeat | null {
  return useSyncExternalStore(subscribeBlockRepeat, readPendingBlockRepeat, readPendingBlockRepeat);
}

/** See `confirmStore.ts`'s own docblock on why this reads the store instead of a local `useState`. */
function useBlockRepeatBusy(): boolean {
  return useSyncExternalStore(subscribeBlockRepeat, readBlockRepeatAnswered, readBlockRepeatAnswered);
}

export interface BlockRepeatDialogHostProps {
  /**
   * `App\Services\BlockRepeatChrome::labels()`'s nine words, or `null` on a
   * page a future unit's wiring has not fed them to yet — see this file's
   * own top docblock on `ask`'s own gate.
   */
  labels: BlockRepeatLabels | null;
}

export function BlockRepeatDialogHost(props: BlockRepeatDialogHostProps): React.ReactElement | null {
  const { labels } = props;
  const pending = usePendingBlockRepeat();
  const isOpen = pending !== null;
  const busy = useBlockRepeatBusy();

  /** The Until field's own focus, for the ring it draws itself — see `endsOnPicker` below. */
  const [endsFocused, setEndsFocused] = useState(false);

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<Element | null>(null);
  const inertedRef = useRef<HTMLElement[]>([]);

  const onCancel = useCallback(() => {
    cancelBlockRepeat();
  }, []);

  /**
   * `ask` lives on the window for exactly as long as this host has words to
   * draw the dialog with — see this file's own top docblock.
   */
  useEffect(() => {
    publishBlockRepeatAsk(labels !== null);

    return () => publishBlockRepeatAsk(false);
  }, [labels]);

  /**
   * `labels` going `null` does not merely stop DRAWING the dialog — the
   * render guard at the bottom of this component already does that. It must
   * also ANSWER whatever question is open, the same way Escape, the
   * backdrop, the close control, Cancel and an Inertia navigation's own
   * cleanup effect all do below.
   *
   * ⚠️ WITHOUT THIS, THE STORE WEDGES FOREVER. `blockRepeatStore.ts`'s own
   * `askBlockRepeat()` refuses every later ask while `pending !== null`
   * (`confirmStore.ts`'s own "one question at a time" rule) — so a `labels`
   * flip with a question mid-flight would leave that question's promise
   * nobody can ever settle, drawn by a dialog that has already vanished,
   * blocking every ask after it — vanilla or React — for the rest of the
   * page's life.
   */
  useEffect(() => {
    if (labels === null) cancelBlockRepeat();
  }, [labels]);

  /**
   * The opener, captured before anything below moves focus —
   * `ConfirmDialogHost.tsx`'s own "declared first" rule.
   */
  useEffect(() => {
    if (!isOpen) return;

    openerRef.current = document.activeElement;
  }, [isOpen]);

  /**
   * A pending question does not survive an Inertia navigation — resolved
   * `null`, the same answer Escape, the backdrop and Cancel all give. See
   * `ConfirmDialogHost.tsx`'s own docblock for why `usePage()`'s reactivity
   * and a layout effect's cleanup, rather than `router.on('navigate')` or a
   * passive effect, are both load-bearing here.
   */
  const { url: pageUrl, props: pageProps } = usePage();
  // `reader.region.weekStart` — plan §5, for the seven weekday discs' own
  // display order (values stay ISO; see `weekdayNames`'s own docblock).
  const firstDay =
    (pageProps as unknown as { reader?: { region?: { weekStart: number } } }).reader?.region?.weekStart ?? 1;

  useLayoutEffect(
    () => () => {
      onCancel();
    },
    [pageUrl, onCancel]
  );

  /** The page underneath does not scroll while the dialog is over it. */
  useEffect(() => {
    if (!isOpen) return;

    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previous;
    };
  }, [isOpen]);

  /**
   * Focus the frequency field on open, and keep Tab inside the box — keyed
   * on `isOpen` ALONE, never on `pending`. See this file's own top docblock.
   */
  useEffect(() => {
    if (!isOpen) return;

    const overlay = overlayRef.current;

    overlay?.querySelector<HTMLElement>(`[data-testid="${TEST_ID}-frequency-control"]`)?.focus();

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Tab' || overlay === null) return;

      const focusable = Array.from(overlay.querySelectorAll<HTMLElement>(FOCUSABLE));

      if (focusable.length === 0) return;

      const first = focusable[0] as HTMLElement;
      const last = focusable[focusable.length - 1] as HTMLElement;

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', onKeyDown);

    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  /**
   * The caret goes back to the field a refusal is about —
   * `block-repeat.js:579-583`'s own `refuse(why); ends.focus();`, restated as
   * an effect because `submitBlockRepeat()` lives in the store and only SETS
   * `errorKey` — it has no DOM node of its own to call `.focus()` on.
   *
   * ⚠️ KEYED ON `pending?.errorKey`, NEVER ON `pending` ITSELF — the same
   * distinction the initial-focus effect above draws, for the identical
   * reason: `pending` is REASSIGNED on every field edit, and `errorKey` is
   * only one of its members. A dependency on the whole object would steal
   * focus back to this field on every keystroke anywhere else in the form; a
   * dependency on the string-or-`null` alone only fires when `errorKey`
   * itself moves — set by `submitBlockRepeat()`'s own refusal, cleared the
   * instant `setBlockRepeatEnds()` runs again.
   */
  useEffect(() => {
    if (pending === null || pending.errorKey === null) return;

    overlayRef.current?.querySelector<HTMLElement>(`[data-testid="${TEST_ID}-ends"]`)?.focus();
  }, [pending?.errorKey]);

  /**
   * Escape — this ask's place at the top of the overlay stack, for as long as
   * it is open. `openOverlay()` is the `window`-capture listener, the
   * top-of-stack test and the immediate stop in one call; the release it
   * returns is this effect's cleanup, which is what gives the stack back on
   * an unmount as well as on a close. See this file's own top docblock.
   */
  useEffect(() => {
    if (!isOpen) return;

    // The root, so `closeOverlayAround()` can reach this dialog from outside
    // React — see `overlayInert.ts`.
    return openOverlay(onCancel, backdropRef.current);
  }, [isOpen, onCancel]);

  /**
   * Everything outside the dialog is `inert` while it is up — wearing
   * `OVERLAY_ATTR`, `PromptDialogHost.tsx`'s own choice, restated: this is
   * exactly the "ninth case" `overlayInert.ts`'s own docblock names.
   */
  useEffect(() => {
    if (!isOpen) return;

    inertedRef.current = sweepInert(backdropRef.current);

    return () => {
      releaseInert(inertedRef.current);
      inertedRef.current = [];
    };
  }, [isOpen]);

  /**
   * Focus back where the reader left it — declared AFTER the inert effect
   * above, `ConfirmDialogHost.tsx`'s own ordering: an element inside an
   * `inert` subtree is not focusable, so the reverse order would be a
   * silent no-op.
   */
  useEffect(() => {
    if (!isOpen) return;

    return () => {
      if (openerRef.current instanceof HTMLElement) {
        openerRef.current.focus();
      }
    };
  }, [isOpen]);

  /**
   * The seven weekday discs' own names — `blockRepeatStore.ts`'s
   * `weekdayName()`, called with the reader's own language. Recomputed only
   * when the language changes, which `useMemo` catches for free since a
   * `document.documentElement.lang` read is otherwise the same seven calls
   * on every keystroke the reader makes elsewhere in the form.
   */
  const lang = typeof document === 'undefined' ? undefined : document.documentElement.lang;

  const weekdayNames = useMemo(
    () => [1, 2, 3, 4, 5, 6, 7].map((iso) => weekdayName(iso, lang)),
    [lang]
  );

  if (pending === null || labels === null) return null;

  const iconNode = <i className="fas fa-rotate" aria-hidden="true" />;

  /**
   * The real date control, filling the slot `BlockRepeatDialog` leaves for
   * one — `SchedulePickerHost.tsx`'s own `endsOnPicker`, restated for this
   * window, and the reason the two other React surfaces that ask for an end
   * date already build theirs here rather than in Tier A.
   *
   * ⚠️ `title` IS THE WHOLE POINT, NOT DECORATION. An empty date is how
   * "never" is said, which a date control has no way of showing — the partial
   * said exactly that and answered it with `uk-tooltip`, and the word
   * `BlockRepeatChrome::labels()` resolves is otherwise shipped the length of
   * the chrome prop to reach no pixel: a `placeholder` on `<input
   * type="date">` is painted by no browser, and it is not the accessible name
   * either. `@piju/ui`'s `TextInput` takes no `title` on purpose (React Native
   * has no hover), so this is Tier B's to hand over, exactly as the date
   * control itself is.
   *
   * ⚠️ AND IT IS CONTROLLED BY THE DRAFT, WHICH IS WHY THERE IS NO COMMIT
   * DANCE HERE. `block-repeat.js` read this field on `change` and nothing
   * else; a date control fires `change` when its picker settles or when a
   * typed date is complete, never mid-word, so there is no caret to protect
   * and the box can simply be what the draft says — which is also what keeps
   * it from ever showing a date the save will not use.
   */
  const endsOnPicker = (
    <input
      type="date"
      value={pending.draft.ends_on}
      aria-label={labels.repeatEndsOn}
      title={labels.repeatEndsNever}
      readOnly={busy}
      onChange={(event) => setBlockRepeatEnds(event.target.value)}
      onFocus={() => setEndsFocused(true)}
      onBlur={() => setEndsFocused(false)}
      // `block-repeat.blade.php`'s own note: the partial was a real `<form>`,
      // so Return anywhere inside it submitted. There is no form here to
      // carry that for free.
      onKeyDown={(event) => {
        if (event.key !== 'Enter') return;

        event.preventDefault();
        submitBlockRepeat();
      }}
      style={{
        boxSizing: 'border-box',
        width: '100%',
        padding: '8px 10px',
        borderRadius: 8,
        // `.tasks-schedule-input:focus` (`app-drawer.css:3803`): the accent
        // as the border and a 2px tint halo. `outline: none` alone — which is
        // all this window had — is a field with no focus indicator at all,
        // and the reference shot of the refusal is a shot of this ring.
        border: `1px solid ${endsFocused ? 'var(--accent)' : 'var(--line)'}`,
        boxShadow: endsFocused ? '0 0 0 2px color-mix(in srgb, var(--accent) 18%, transparent)' : 'none',
        background: 'var(--surface)',
        color: 'var(--ink)',
        fontFamily: 'var(--font-sans)',
        fontSize: '0.85rem',
        outline: 'none',
      }}
      data-testid={`${TEST_ID}-ends`}
    />
  );

  return createPortal(
    <div
      ref={backdropRef}
      {...{ [OVERLAY_ATTR]: '' }}
      data-testid={`${TEST_ID}-backdrop`}
      // `mousedown`, not `click`, and only when it landed on the backdrop
      // itself — `ConfirmDialogHost.tsx`'s own test.
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
      style={{
        boxSizing: 'border-box',
        position: 'fixed',
        inset: 0,
        zIndex: LAYER,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        background: 'color-mix(in srgb, var(--shade-deep) 45%, transparent)',
      }}
    >
      <div
        ref={overlayRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        data-testid={`${TEST_ID}-dialog`}
        style={{
          boxSizing: 'border-box',
          display: 'block',
          width: '100%',
          // `.tasks-prompt-modal .tasks-prompt-dialog { width: 24rem }`
          // (`app-drawer.css:4830`) — 384px against UIkit's own `html
          // { font-size: 16px }`, which is the width the prompt and the
          // delete dialog this window borrows its shell from both draw. 420
          // was 36px of a column nothing else in the product is.
          maxWidth: 'min(384px, 100%)',
          maxHeight: '100%',
          overflowY: 'auto',
          background: 'var(--surface)',
          // ⚠️ 14, NOT THE 12 THIS PANEL SHIPPED WITH — AND UNLIKE THE THREE
          // NUMBERS `EventDetailDialog.tsx`'s own `dialog` style records,
          // THIS ONE IS NOT A CHOICE BETWEEN REACT AND THE BLADE. Both
          // references say 14: `.tasks-prompt-modal .tasks-prompt-dialog`
          // itself is `border-radius: 14px` (`app-drawer.css:4834`), and
          // `PromptDialogHost.tsx` and `EventDetailDialogHost.tsx` already
          // draw it. This window borrows the prompt's whole shell (see
          // `maxWidth` directly above), so it has no corner of its own to
          // keep — the 12 was a port miss with nothing behind it, found
          // while reconciling the family on 2026-09-17 and fixed rather than
          // filed. Pinned by this host's own "the column" sibling test.
          //
          // ⚠️ `ConfirmDialogHost.tsx:370` IS STILL 12, AND IS NOT THIS
          // UNIT'S TO MOVE. It is the one overlay panel left disagreeing
          // with the family after this change; whoever owns that file brings
          // it to 14 in its own commit. Flagged here rather than left to be
          // found by the next reader diffing the two hosts.
          borderRadius: 14,
          boxShadow: 'var(--shadow-md)',
        }}
      >
        <BlockRepeatDialog
          titleId={TITLE_ID}
          title={pending.editing ? t('time_block_recur_edit_title') : t('time_block_recur_new_title')}
          body={pending.editing ? t('time_block_recur_edit_body') : t('time_block_recur_new_body')}
          labels={labels}
          frequencies={FREQUENCIES}
          draft={pending.draft}
          weekdayNames={weekdayNames}
          firstDay={firstDay}
          error={pending.errorKey === null ? null : t(pending.errorKey)}
          goLabel={t('prompt_go')}
          cancelLabel={t('confirm_cancel')}
          closeLabel={t('close')}
          icon={iconNode}
          endsOnPicker={endsOnPicker}
          // ⚠️ `openOverlay` ITSELF, NOT A LAMBDA AROUND IT. Its signature IS
          // this prop's, its identity is a module function's — stable for the
          // life of the open list, which `Select`'s own effect depends on —
          // and it is the same stack every dialog in the chrome already takes
          // its turn on, so a list opened inside the topmost of two dialogs
          // answers Escape first and hands the top straight back when it
          // closes. See `BlockRepeatDialog.tsx`'s own docblock on what this
          // pays back.
          onFrequencyListOpen={openOverlay}
          onFrequencyChange={setBlockRepeatFrequency}
          onIntervalCommit={setBlockRepeatInterval}
          onToggleWeekday={toggleBlockRepeatWeekday}
          onEndsCommit={setBlockRepeatEnds}
          onSubmit={submitBlockRepeat}
          onCancel={onCancel}
          busy={busy}
          testID={TEST_ID}
        />
      </div>
    </div>,
    document.body
  );
}
