/**
 * "Merge duplicate…" as its own sheet — the phone's host for the shared Tier
 * A `MergeDialog` (`@piju/ui/components/app/task/TaskDialogs`), the same
 * search/preview/confirm flow the web's `TaskSurface.tsx` drives
 * (`merge_search`/`merge_no_match`/`merge_bin_note`/`merge_swap`/
 * `merge_back`/`merge_confirm`/`merge_done`). Routed only (D20, `formSheet`,
 * `fitToContents`) — merge is drawer-only (`TaskActions`'s own `if (drawer &&
 * canEdit === true)` guard), so no unrouted `Modal` variant is needed the way
 * `ChoiceSheet` keeps one for `TaskActions`'s anchored menus.
 *
 * ⚠️ EVERY TRANSPORT/DB CALL LIVES IN THE OPENER (`TaskActions`'s own
 * `search`/`preview`/`confirm` props), not here — the same split `WhenSheet`
 * draws between "what to show" and "what a commit writes". This file owns
 * only the phase/query/swap state a `MergeDialog` needs redrawn.
 *
 * ⚠️ SWAP RE-PREVIEWS THE OTHER WAY, IT DOES NOT FLIP LOCAL STRINGS. Pressing
 * "Keep 'X' instead" swaps which id is the survivor/absorbed and asks
 * `preview` again — the counts, the sentence and the swap label's own name
 * all come from the SERVER's answer for the new direction, never guessed by
 * reversing the first preview in place.
 */
import React, { useEffect, useRef, useState } from 'react';

import { MergeDialog, type MergeOption, type MergePhase } from '@piju/ui/components/app/task/TaskDialogs';
import { SharedTokens } from '../SharedTokens';
import { useSheetRoute } from './host';

const QUERY_DEBOUNCE_MS = 200;

export interface MergePreviewResult {
  moved: Record<string, unknown>;
  survivor: string;
  absorbed: string;
}

export interface MergeSheetProps {
  /** The drawer's own task — the survivor unless `preview`/`confirm` are asked with it swapped in as absorbed. */
  currentId: number;
  title: string;
  cancelLabel: string;
  searchPlaceholder: string;
  loadingLabel: string;
  noMatch: string;
  nothingMoves: string;
  binNote: string;
  backLabel: string;
  goLabel: string;
  sentenceFor: (absorbed: string, survivor: string) => string;
  swapLabelFor: (absorbedTitle: string) => string;
  moveLinesFor: (moved: Record<string, unknown>) => string[];
  /** `error` is a finished, already-translated sentence — a refusal (fix round, finding 3: offline stays offline, never "no match"). */
  search: (query: string) => Promise<MergeOption[] | { error: string }>;
  /** `error` is a finished, already-translated sentence — a refusal or `merge_failed`. */
  preview: (survivorId: number, absorbedId: number) => Promise<MergePreviewResult | { error: string }>;
  confirm: (survivorId: number, absorbedId: number, moved: Record<string, unknown>) => Promise<boolean>;
  onClose: () => void;
  /**
   * Fix round, finding 1: only after a SUCCESSFUL confirm, and only once this
   * sheet is already popped — never before, so the drawer underneath is free
   * to replace or drop one of its own routes without a stale focus check.
   */
  onMerged: (survivorId: number, absorbedId: number) => void;
}

export function MergeSheetRoute(): React.ReactElement | null {
  const { props, settle, hold } = useSheetRoute<MergeSheetProps>();
  const [phase, setPhase] = useState<MergePhase>('pick');
  const [state, setState] = useState<string | null>(null);
  const [options, setOptions] = useState<MergeOption[]>([]);
  const [pickedId, setPickedId] = useState<number | null>(null);
  const [swapped, setSwapped] = useState(false);
  const [sentence, setSentence] = useState<string | null>(null);
  const [moves, setMoves] = useState<string[]>([]);
  const [swapLabel, setSwapLabel] = useState<string | null>(null);
  const [moved, setMoved] = useState<Record<string, unknown>>({});
  // Fix round, finding 3: no successful preview yet (none asked, one failed,
  // or a newer pick/swap is still in flight) disables Go — `moved` alone
  // isn't enough, an empty `{}` is also what a fresh pick starts from.
  const [previewOk, setPreviewOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const queryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Fix round, finding 3: bumped on every pick/swap so a preview answer that
  // lands after a newer one was already asked for is silently dropped.
  const previewSeq = useRef(0);

  useEffect(() => () => { if (queryTimer.current !== null) clearTimeout(queryTimer.current); }, []);

  if (!props) return null;

  const runPreview = (nextSwapped: boolean, forId: number): void => {
    const survivorId = nextSwapped ? forId : props.currentId;
    const absorbedId = nextSwapped ? props.currentId : forId;
    const seq = (previewSeq.current += 1);

    setBusy(true);
    setSentence(null);
    setMoves([]);
    setSwapLabel(null);
    setMoved({});
    setPreviewOk(false);

    void props.preview(survivorId, absorbedId).then((result) => {
      // A superseded answer (another pick/swap already asked again): drop it.
      if (seq !== previewSeq.current) return;

      setBusy(false);

      if ('error' in result) {
        setSentence(result.error);

        return;
      }

      setMoved(result.moved);
      const lines = props.moveLinesFor(result.moved);
      setSentence(props.sentenceFor(result.absorbed, result.survivor));
      setMoves(lines.length === 0 ? [props.nothingMoves] : lines);
      setSwapLabel(props.swapLabelFor(result.absorbed));
      setPreviewOk(true);
    });
  };

  const onQueryChange = (query: string): void => {
    if (queryTimer.current !== null) clearTimeout(queryTimer.current);

    const trimmed = query.trim();

    if (trimmed === '') {
      setOptions([]);
      setState(null);

      return;
    }

    setState(props.loadingLabel);
    queryTimer.current = setTimeout(() => {
      void props.search(trimmed).then((found) => {
        // Fix round, finding 3: a refused search (offline, a refusal sentence
        // from the server) says so — never "no match", which is a real answer.
        if ('error' in found) {
          setOptions([]);
          setState(found.error);

          return;
        }

        setOptions(found);
        setState(found.length === 0 ? props.noMatch : null);
      }).catch(() => {
        setOptions([]);
        setState(props.noMatch);
      });
    }, QUERY_DEBOUNCE_MS);
  };

  const onPick = (option: MergeOption): void => {
    setPickedId(option.id);
    setSwapped(false);
    setPhase('confirm');
    runPreview(false, option.id);
  };

  const onSwap = (): void => {
    if (pickedId === null) return;
    const next = !swapped;

    setSwapped(next);
    runPreview(next, pickedId);
  };

  const onBack = (): void => {
    previewSeq.current += 1;
    setPhase('pick');
    setPickedId(null);
    setSwapped(false);
    setMoved({});
    setPreviewOk(false);
  };

  const onConfirm = (): void => {
    if (pickedId === null || !previewOk) return;
    const survivorId = swapped ? pickedId : props.currentId;
    const absorbedId = swapped ? props.currentId : pickedId;

    setBusy(true);
    // ⚠️ HELD, `FormSheet`'s own rule: a native swipe mid-write must not pop
    // the route out from under a merge already sent to the server.
    void hold(() => props.confirm(survivorId, absorbedId, moved)).then((ok) => {
      setBusy(false);
      if (ok) {
        settle(props.onClose);
        // ⚠️ AFTER `settle`, NOT BEFORE — but `settle`'s own pop can still be
        // gated behind `useSheetRoute`'s `busy` (`hold`'s `setBusy(false)`
        // has not committed a render yet at this exact point, so the guard
        // reads the stale, still-busy value and would silently refuse a
        // reset that removes this route). One tick is enough for that
        // render to land, so the drawer beneath finds this sheet truly gone.
        setTimeout(() => props.onMerged(survivorId, absorbedId), 0);
      }
    });
  };

  return (
    // ⚠️ SAME BUG AS `AccessSheet.tsx`: `MergeDialog` is Tier A and reads
    // `useTokens()`, which answers the portable context's own light default
    // (`tokens.tsx`) until something provides the app's palette — this sheet
    // never did, so it drew light regardless of the phone's own dark mode.
    <SharedTokens>
      <MergeDialog
        open
        phase={phase}
        title={props.title}
        cancelLabel={props.cancelLabel}
        searchPlaceholder={props.searchPlaceholder}
        onQueryChange={onQueryChange}
        state={state}
        options={options}
        onPick={onPick}
        sentence={sentence}
        moves={moves}
        binNote={props.binNote}
        swapLabel={swapLabel}
        onSwap={onSwap}
        onBack={onBack}
        backLabel={props.backLabel}
        goLabel={props.goLabel}
        busy={busy || !previewOk}
        onConfirm={onConfirm}
        onCancel={() => settle(props.onClose)}
        testID="merge-sheet"
      />
    </SharedTokens>
  );
}
