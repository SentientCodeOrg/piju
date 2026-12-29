/**
 * A half-typed settings form survives a trip to another tab.
 *
 * ⚠️ MODULE STATE, THE SAME SHAPE `../chrome/here.ts` USES, and for the same
 * reason: the vanilla modal kept a tab's body as a detached DOM element while
 * another tab was shown, so a half-filled form was never lost to a click on
 * the rail (`AnswersSettingsPanel`'s own docblock states the rule this
 * replaces). Nine mounted Tier B containers would pay for that with nine live
 * trees instead of one; a draft per tab, kept here rather than in any one
 * container's state, is the cheaper way to the same guarantee — a tab
 * unmounted and remounted (by a rail click, by the dialog closing and
 * reopening) sees what was typed before it went away.
 *
 * ⚠️ A DRAFT IS THE WHOLE FORM, NOT A DIFF. `useSettingsForm` writes the
 * complete `values` object on every `setData`, so a draft read back is always
 * a full value for that tab's own type — never a partial patch this module
 * would have to merge.
 *
 * ⚠️ APPEARANCE IS THE ONE TAB WHOSE DRAFT IS CLEARED ON THE HOST'S *CLOSE*,
 * NOT ON A SUCCESSFUL SAVE — plan §8: the live preview it writes straight onto
 * `<html>` is restored at that same moment, or the draft map and the document
 * would disagree about what is showing between now and the next open.
 * The host's close does exactly that and no more: `Dialog.tsx`'s
 * `closeAndRestore()` calls `clearDraft()` for `account-appearance` and
 * `account-appearance-reset`, beside the restore itself. Every other tab's own
 * draft is cleared by `useSettingsForm`'s `submit()` on an `ok` answer, and by
 * its `reset()`.
 *
 * ⚠️ `clearAllDrafts()` IS NOT THAT CALL. It started as the hammer a TEST uses
 * to start from nothing, and it drops the `moved` map below with the drafts
 * for the same reason — but the desktop's `settingsCache.ts` now calls it too,
 * at sign-out (M1 of the A3 review): every draft here is keyed by tab name
 * alone, never by account, so a half-typed calendar subscription URL — a
 * credential — would otherwise survive into whichever account signs in next.
 * Wiring it to the host's CLOSE (an open dialog, a rail click) would still be a
 * change of behaviour, not tidying — a consent this module recorded for a tab
 * nobody has
 * opened would be thrown away by the reader closing the dialog, and the next
 * Save would revert it.
 *
 * ⚠️ AND ONE THING A DRAFT MAP ALONE CANNOT DO: TELL A FORM THAT IS ALREADY
 * ON SCREEN. `useSettingsForm` seeds its `values` once, from `readDraft(tab)
 * ?? initial`, and never looks at either again — so writing this map reaches a
 * tab that has not mounted yet and nothing else. That is right for every
 * writer it had, all of which ARE the mounted form. It is wrong for the one
 * writer that is not: `chrome/TimezoneBanner.tsx` can move `users.timezone`
 * out from under an open Profile tab (a consent pressed on the bar, or the
 * standing `timezone_auto` preference posting silently), and the next Save on
 * that tab would post the zone the page was rendered with straight back over
 * the consent, with no message anywhere, for ever.
 *
 * `patchDraft()` is the whole answer, and it is deliberately narrow: ONE
 * field the SERVER moved — recorded here, merged into the stored draft if
 * there is one, and announced to whatever is mounted on that tab. It is not a
 * second way to write a form: `writeDraft()` stays the only one.
 *
 * ⚠️ AND THE ORDERING THAT ACTUALLY HAPPENS IS THE ONE WITH NEITHER — no
 * draft and nothing mounted. A reader on `/mine` who has never opened Profile
 * presses "Update my time zone": there is no draft to merge into and no
 * listener to notify, so for one round `patchDraft()` recorded the consent
 * NOWHERE. They then opened Settings › Profile, whose props can predate the
 * consent (a per-open cache hit from before it, a prefetched or
 * history-restored page object, a Blade document the bar was pressed on),
 * typed a new display name and pressed Save — and `ProfileController::update()`
 * wrote `timezone` back unconditionally, reverting the consent in silence.
 *
 * ⚠️ SO A SECOND, SMALLER MAP — `moved` — AND NOT A DRAFT WRITTEN FOR A TAB
 * THAT HAS NONE. A bare `{ timezone }` in `drafts` would be a PARTIAL draft,
 * and this module's own "a draft is the WHOLE form" invariant is what
 * `useSettingsForm` relies on when it seeds `readDraft(tab) ?? initial`: the
 * next mount would come up with every other field gone. Merging it over
 * `initial` at seed time instead would fix that one hazard and leave two
 * others — `readDraft()` would start answering a value for a tab the reader
 * has never touched (the honest signal any "are there unsaved changes?"
 * question is built on), and a draft, once created, outlives the props it was
 * merged with. `moved` is a different fact from a draft and is kept as one:
 * FIELDS THE SERVER HAS ALREADY WRITTEN, which `useSettingsForm` lays over
 * whatever it seeds from — restricted to fields that form already has, so
 * nothing can be smuggled into a body it then posts. It holds only what was
 * patched, so it can resurrect nothing else, and a successful save (which
 * posts those fields itself, from newer values) drops it.
 */

const drafts = new Map<string, unknown>();

/**
 * Fields the SERVER has moved since this document was rendered, by tab — see
 * the class docblock. Never a whole form, never the reader's own typing.
 */
const moved = new Map<string, Record<string, unknown>>();

/** Mounted forms, by tab — see `patchDraft()`. */
const patched = new Map<string, Set<(patch: Record<string, unknown>) => void>>();

/** The tab's last written draft, or `undefined` if it has none (or never had one). */
export function readDraft<T>(tab: string): Partial<T> | undefined {
  return drafts.has(tab) ? (drafts.get(tab) as Partial<T>) : undefined;
}

/** Overwrite the tab's draft with the form's current, complete values. */
export function writeDraft<T>(tab: string, values: Partial<T>): void {
  drafts.set(tab, values);
}

/** That tab's own save (or its own `reset()`) — see the class docblock above. */
export function clearDraft(tab: string): void {
  drafts.delete(tab);
}

/**
 * The fields the server has moved on that tab, or `undefined` — see the class
 * docblock. Read at seed time by `useSettingsForm`; nothing else reads it.
 */
export function readMoved(tab: string): Record<string, unknown> | undefined {
  return moved.get(tab);
}

/**
 * That tab's own successful SAVE, and nothing narrower.
 *
 * ⚠️ NOT `clearDraft()`'s TWIN, AND DELIBERATELY NOT CALLED BY `reset()`. A
 * draft is the reader's typing, which `reset()` exists to throw away; `moved`
 * is the server's own row, which `reset()` has no business reverting — a
 * Reset that dropped it would put the stale rendered zone back in the form and
 * hand the next Save the very revert this module exists to stop. A save is
 * different: it posts those same fields itself, from values at least as new,
 * so what the row holds afterwards is what was just sent and this record has
 * nothing left to correct. Keeping it past that point would let it override a
 * FRESHER value the next mount is seeded with.
 */
export function clearMoved(tab: string): void {
  moved.delete(tab);
}

/** The host's close, and only the host's close — see the Appearance note above. */
export function clearAllDrafts(): void {
  drafts.clear();
  moved.clear();
}

/**
 * A field the SERVER changed while this tab may be open: recorded for a mount
 * that has not happened yet, merged into the stored draft if there is one, and
 * handed to whatever is mounted on that tab right now.
 *
 * ⚠️ ALL THREE, BECAUSE A READER CAN BE IN ALL THREE STATES. The mounted form
 * is the one the reader is looking at; the draft is the tab they typed on and
 * left; `moved` is the tab they have never opened, which is the state most
 * readers are actually in when the bar is pressed — and the one a round of
 * review passed over, because every test arranged one of the other two.
 *
 * ⚠️ IT MERGES, IT DOES NOT CLEAR. The first round's remedy for this same
 * collision was `clearDraft(tab)`, which threw away a half-typed display name,
 * a username and a pending email change to correct one field nobody had
 * touched — and, being a map operation, did nothing at all to the form the
 * reader was actually looking at.
 *
 * ⚠️ AND IT STILL WRITES NO DRAFT WHERE THERE WAS NONE. `readDraft()` goes on
 * answering `undefined` for a tab the reader has never touched — see the class
 * docblock on why that is worth a second map rather than a partial draft.
 */
export function patchDraft(tab: string, patch: Record<string, unknown>): void {
  moved.set(tab, { ...(moved.get(tab) ?? {}), ...patch });

  const draft = drafts.get(tab);

  if (draft !== undefined && draft !== null && typeof draft === 'object') {
    drafts.set(tab, { ...(draft as Record<string, unknown>), ...patch });
  }

  patched.get(tab)?.forEach((notify) => notify(patch));
}

/**
 * A mounted form asking to be told. Returns its own unsubscribe, which is what
 * `useSettingsForm`'s effect returns in turn — a tab that unmounts stops being
 * notified, and the last one out leaves nothing behind in the map.
 */
export function onDraftPatched(tab: string, notify: (patch: Record<string, unknown>) => void): () => void {
  const listeners = patched.get(tab) ?? new Set<(patch: Record<string, unknown>) => void>();

  listeners.add(notify);
  patched.set(tab, listeners);

  return (): void => {
    listeners.delete(notify);

    if (listeners.size === 0) patched.delete(tab);
  };
}
