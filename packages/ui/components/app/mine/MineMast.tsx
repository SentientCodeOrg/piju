/**
 * `/mine`'s own masthead — the chips beside the title and the actions pushed
 * right, `my-tasks.blade.php:20-62`'s `<x-app-bar>` ported. The sibling of
 * `../Mast.tsx`'s `MastChips`/`MastActions`, not a caller of them: this page
 * has no board identity (no face, no editable name, no audience, no pin), so
 * there is nothing here matching `MastViewProps`'s shape — see
 * `App\Services\Mine\MineScreen::mast()`'s own docblock on why it was built
 * fresh rather than through `SpaceMast::for()`.
 *
 * ⚠️ TWO EXPORTS, NOT ONE, FOR THE SAME REASON `Mast.tsx` HAS THREE.
 * `AppBarPage` portals `chips` and `actions` into two separate anchors
 * (`AppBarPage.tsx`'s own docblock), so a single component covering both
 * could not be handed to two different props without an extra host layer.
 * `Mine.tsx` has no board-identity popovers to place (no `IdentityEditor`, no
 * `AccessRoster`), so unlike `Files.tsx`'s `MastHost` render-prop this page
 * needs no Tier B host at all: it renders `<MineMastChips .../>` and
 * `<MineMastActions .../>` directly as `AppBarPage`'s `chips`/`actions`.
 *
 * ⚠️ NO `title`/HEADING HERE, ON PURPOSE. `Mine.tsx`'s own docblock: this bar
 * draws a plain `<h1>` from `AppBarPage`'s own `title` fallback (no `heading`
 * passed), the same string `AppScreenProps.title` already carries and
 * `useChrome` already uses — `Blade` prints the identical `__('app.my_tasks')`
 * twice too (`@section('title', ...)` and `<x-app-bar :title="...">`), so
 * this file draws only what neither of those two already covers: the chips
 * and the actions. The wire's own `mast.title` is therefore read by
 * `Mine.tsx` alone, never handed down here — reported in this batch's own
 * report as a field that arrives on the wire and is not separately consumed.
 *
 * ⚠️ TIER A. `@piju/ui` primitives only, every sentence/glyph/href already
 * finished server-side — a glyph is drawn only by handing it to
 * `props.icon(glyph)`, never rendered as a class name here.
 *
 * ⚠️ THE PERSONAL NOTE IS THE ONE POPOVER THIS FILE OWNS, exactly as
 * `Mast.tsx`'s own `MastChips` keeps `noteOpen` local state for the same
 * popover on a real board — it needs no viewport measurement
 * (`space-personal-pop.blade.php`'s own `uk-dropdown` is a fixed
 * `pos: bottom-left` offset), so nothing here asks a container to place it.
 * `../PersonalNote.tsx` already draws the popover body; this file draws only
 * the trigger chip (`fas fa-user` + the word + `fas fa-circle-info`,
 * `space-personal-pop.blade.php:32-37`) and owns the open/closed flag.
 *
 * ⚠️ THE COUNT CHIP IS NOT ON THE WIRE. `my-tasks.blade.php:28-30` prints
 * `trans_choice('app.task_count', count($tasks) + count($assignedGroup['tasks']))`
 * inline in the Blade masthead — a sentence that would be wrong the moment
 * this page pages past `MineWire::PAGE_SIZE` and the true total goes unknown
 * (`total: null` — see `MineCommonProps::total`'s own docblock). `Mine.tsx`
 * decides between `tChoice('task_count', total)` and
 * `tChoice('task_count_more', loaded)` and hands this file the FINISHED
 * string, the same "a sentence that can change before the server speaks
 * again is chosen in the browser" rule `react.md` states for Trash's own
 * masthead count.
 *
 * ⚠️ `data-quick-add-open` / `data-plan-ai-open` ARE DELIBERATELY NOT DRAWN
 * HERE — READ THIS BEFORE RESTORING THEM. This file used to sit beside
 * `../Mast.tsx`'s own `dataSet={{ quickAddOpen: '' }}` route (a no-op
 * `onPress`, the attribute reaching the DOM being "the whole of what makes
 * them work" through `web/quickAdd/box.ts`'s/`web/planWithAi.ts`'s own
 * `document.addEventListener('click', ...)` delegation) without adopting it.
 * That route never worked, proven in a browser rather than argued:
 * react-native-web's `PressResponder` calls `event.stopPropagation()`
 * UNCONDITIONALLY, before it even inspects `onPress`
 * (`node_modules/react-native-web/dist/modules/usePressEvents/
 * PressResponder.js`'s own `onClick`), and both listeners bind on `document`
 * in the BUBBLE phase with no `{capture: true}` — so a click starting inside
 * ANY `Pressable`, `dataSet` attribute or not, never reaches either delegate.
 * (This cited `web/quickAdd/box.ts:5857`, wrong by 190 lines and moot since
 * round 4b-ii deleted that file: the `[data-quick-add-open]` delegate is
 * `web/chrome/QuickAddHost.tsx`'s now. `web/planWithAi.ts:1714` did too, until
 * round 6 (2026-09-18) deleted that file as well: the `[data-plan-ai-open]`
 * delegate is `web/app/plan/PlanWithAiHost.tsx`'s now.)
 * `../Mast.tsx` carried this same route on Files and Notes since
 * page 4 crossed, and has now been fixed the same way this file always was.
 *
 * So: this file takes real callback props — `onQuickAdd`/`onAiAssist`,
 * fired from a real `onPress` — "invert the bridge: React owns the press",
 * per this stage's own brief. `Mine.tsx` wires both to
 * `resources/js/web/seams.ts`'s `quickAdd()`/`planWithAi()` — real, callable
 * doors onto `window.TasksQuickAdd.open()` and, the plan window's global
 * having gone with its port, that store — not a no-op; see `Mine.tsx`'s own
 * docblock for the two globals' shape and guards. This file itself asks
 * nothing of `window`: it only calls whichever function it was handed,
 * exactly as `onPin`/`onNavigate` already do on `../Mast.tsx`.
 */

import React, { useState, useId } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import type { MastAction } from '../Mast';
import { PersonalNote, type PersonalNotePoint } from '../PersonalNote';

/** `MineScreen::mast()`'s `personalNote` bundle — a plain literal, never `SpaceMast::personalNote()` (see that method's own docblock on why). */
export interface MineMastPersonalNote {
  /** `fas fa-user` — the trigger chip's own leading glyph, never the popover's. */
  glyph: string;
  /** `fas fa-circle-info` — the trigger chip's trailing mark. */
  markGlyph: string;
  /** `__('app.visibility_short_personal')` — the word on the chip. */
  word: string;
  title: string;
  body: string;
  points: PersonalNotePoint[];
}

/** `MineScreen::mast()`'s `settings` bundle — always present; the reader's own board always has one. */
export interface MineMastSettings {
  href: string;
  label: string;
  glyph: string;
}

export interface MineMastChipsProps {
  personalNote: MineMastPersonalNote;
  /** Finished by `Mine.tsx` — see this file's own docblock on why it is not on the wire. */
  countChip: string;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

/** The chips beside the title — the personal-note chip, a dot, the count. `AppBarPage`'s `chips` prop. */
export function MineMastChips(props: MineMastChipsProps): React.ReactElement {
  const tokens = useTokens();
  const [noteOpen, setNoteOpen] = useState(false);
  const personalNoteId = useId();
  const [notePressed, setNotePressed] = useState(false);
  const dismissNote = () => { setNoteOpen(false); setNotePressed(false); };
  // `.tasks-personal-note-btn:hover, [aria-expanded="true"]` (app.css:17712-
  // 17717) — one look for both; `noteOpen` already answers the second half.
  const [personalHovered, setPersonalHovered] = useState(false);
  const personalActive = noteOpen || personalHovered;

  const styles = StyleSheet.create({
    chipsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6.4,
    },
    dot: {
      width: 3,
      height: 3,
      borderRadius: 2,
      backgroundColor: tokens['line-strong'],
    },
    chipText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      color: tokens.muted,
      lineHeight: 18.72,
    },
    personalWrap: {
      paddingBottom: 10,
      marginBottom: -10,
      position: 'relative',
    },
    personalBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      paddingBlock: 1.9,
      paddingInline: 7.2,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    personalBtnActive: {
      backgroundColor: tokens['surface-2'],
      borderColor: tokens.line,
    },
    // `.tasks-personal-note-btn { color: inherit; }` (app.css:17697-17709)
    // rests on `.app-bar-chips`' own `--muted` (app-chrome.css:718-729), NOT
    // `--ink` — this button carries no colour of its own at rest, and this
    // port drew one anyway. Reused for the leading glyph too (render below),
    // the same call `Mast.tsx`'s own `personalWord` makes for its identical
    // icon ("looks like the audience button beside it — same pill, same
    // weight", that file's own docblock).
    personalWord: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      fontWeight: 700,
      color: tokens.muted,
      lineHeight: 18.72,
    },
    // `.tasks-personal-note-btn:hover, [aria-expanded="true"]` (app.css:
    // 17712-17717) sets `color: var(--ink)` on the BUTTON, which the glyph
    // and the word both inherit in Blade (neither carries a colour of its
    // own) — so both take this together, below.
    personalWordActive: {
      color: tokens.ink,
    },
    personalMark: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.4,
      lineHeight: 10.4,
      color: tokens.muted,
      opacity: 0.55,
    },
    // `.tasks-personal-note-mark` carries no colour of its own (app.css:
    // 17727-17730) — it inherits the button's, which turns `--ink` on hover/
    // open (app.css:17712-17717), the same rule `personalWordActive` above
    // restates for the other two children of this button.
    personalMarkActive: {
      color: tokens.ink,
    },
  });

  return (
    <View style={styles.chipsRow} testID={props.testID ?? 'mine-mast-chips'}>
      <View style={[styles.personalWrap, noteOpen && { zIndex: 20 }]} onPointerLeave={dismissNote} testID="mine-mast-personal">
        <Pressable
          role="button"
          accessibilityState={{ expanded: noteOpen }}
              aria-describedby={noteOpen ? personalNoteId : undefined}
          onPress={() => { setNoteOpen(!notePressed); setNotePressed(!notePressed); }}
              onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); dismissNote(); } }}
              onBlur={dismissNote}
          onHoverIn={() => { setPersonalHovered(true); setNoteOpen(true); }}
          onHoverOut={() => setPersonalHovered(false)}
          style={[styles.personalBtn, personalActive && styles.personalBtnActive]}
          testID="mine-mast-personal-note"
        >
          {/* ⚠️ `personalWord`'S OWN STYLE, NOT A BARE `<Text>` — the
              identical treatment `Mast.tsx`'s own leading icon gets for the
              same button. A style-less `<Text>` carries no `fontFamily`, so
              the glyph drew in react-native-web's own fallback face at its
              own unpinned line height and colour instead of the row's. */}
          <Text style={[styles.personalWord, personalActive && styles.personalWordActive]}>{props.icon(props.personalNote.glyph)}</Text>
          <Text style={[styles.personalWord, personalActive && styles.personalWordActive]}>{props.personalNote.word}</Text>
          <Text style={[styles.personalMark, personalActive && styles.personalMarkActive]}>{props.icon(props.personalNote.markGlyph)}</Text>
        </Pressable>

        <PersonalNote
              id={personalNoteId}
          open={noteOpen}
          title={props.personalNote.title}
          body={props.personalNote.body}
          points={props.personalNote.points}
          icon={props.icon}
          testID="mine-mast-personal-note-pop"
        />
      </View>

      <View style={styles.dot} />
      <Text style={styles.chipText} testID="mine-mast-count-chip">
        {props.countChip}
      </Text>
    </View>
  );
}

export interface MineMastActionsProps {
  /** `null` unless the reader may write — `SpaceMast::quickAdd()`, gated on `canEditApp()`. */
  quickAdd: { add: MastAction; aiAssist: MastAction | null } | null;
  /** Absent draws no gear — a host with no settings screen to open (the desktop). The web always passes it. */
  settings?: MineMastSettings;
  icon: (glyph: string) => React.ReactNode;
  /** See this file's own docblock — currently wired to a documented no-op by `Mine.tsx`. */
  onQuickAdd: () => void;
  /** See this file's own docblock — currently wired to a documented no-op by `Mine.tsx`. */
  onAiAssist: () => void;
  /** A Blade destination — the settings gear. */
  onNavigate: (href: string) => void;
  testID?: string;
}

/** The actions pushed right — quick add, the optional AI-assist button, the settings gear. `AppBarPage`'s `actions` prop. */
export function MineMastActions(props: MineMastActionsProps): React.ReactElement {
  const tokens = useTokens();
  // `.nl-btn-primary:hover`/`.nl-btn-ghost:hover` (dispatch-shell.css:221-226,
  // 249-254) — `transform: translateY(-1px)` left off both, matching this
  // batch's own `Mast.tsx` precedent ("no lift idiom exists elsewhere in
  // this Tier A tree").
  const [quickAddHovered, setQuickAddHovered] = useState(false);
  const [aiAssistHovered, setAiAssistHovered] = useState(false);
  const [settingsHovered, setSettingsHovered] = useState(false);

  const styles = StyleSheet.create({
    actionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
    },
    actionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingBlock: 7,
      paddingInline: 13,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
    },
    actionBtnPrimary: {
      backgroundColor: tokens.accent,
      borderColor: 'transparent',
    },
    // `.nl-btn-primary:hover { background: var(--accent-deep); ... }` — the
    // rest of that rule (`color`) is already `on-accent` here.
    actionBtnPrimaryHover: {
      backgroundColor: tokens['accent-deep'],
    },
    // `.nl-btn-ghost:hover { color: var(--ink); border-color: var(--faint);
    // ... }` (dispatch-shell.css:249-254) — border colour only; `color: ink`
    // is a no-op here since `actionText`/`iconOnlyGlyph` below already rest
    // at `tokens.ink` rather than Blade's resting `--ink-soft` (a
    // pre-existing gap, out of scope for this hover fix — `FieldsPane.tsx`'s
    // own `templateHovered` and `SharePane.tsx`'s own ghost button record the
    // identical situation the same way, rather than this file's earlier,
    // inconsistent claim that the resting colour was simply correct), and
    // `translateY(-1px)` has no portable spelling and is dropped.
    actionBtnGhostHover: {
      borderColor: tokens.faint,
    },
    actionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      color: tokens.ink,
    },
    actionTextOnAccent: {
      color: tokens['on-accent'],
    },
    iconOnlyBtn: {
      alignItems: 'center',
      justifyContent: 'center',
      width: 32,
      height: 32,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
    },
    iconOnlyGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 13,
      color: tokens.ink,
    },
  });

  const settings = props.settings;

  return (
    <View style={styles.actionsRow} testID={props.testID ?? 'mine-mast-actions'}>
      {props.quickAdd !== null && (
        <>
          <Pressable
            role="button"
            onPress={props.onQuickAdd}
            accessibilityLabel={props.quickAdd.add.label}
            title={props.quickAdd.add.tooltip}
            onHoverIn={() => setQuickAddHovered(true)}
            onHoverOut={() => setQuickAddHovered(false)}
            style={[styles.actionBtn, styles.actionBtnPrimary, quickAddHovered && styles.actionBtnPrimaryHover]}
            testID="mine-mast-quick-add"
          >
            <Text style={[styles.actionText, styles.actionTextOnAccent]}>{props.icon(props.quickAdd.add.glyph)}</Text>
            <Text style={[styles.actionText, styles.actionTextOnAccent]}>{props.quickAdd.add.label}</Text>
          </Pressable>

          {props.quickAdd.aiAssist !== null && (
            <Pressable
              role="button"
              onPress={props.onAiAssist}
              accessibilityLabel={props.quickAdd.aiAssist.label}
              title={props.quickAdd.aiAssist.tooltip}
              onHoverIn={() => setAiAssistHovered(true)}
              onHoverOut={() => setAiAssistHovered(false)}
              style={[styles.actionBtn, aiAssistHovered && styles.actionBtnGhostHover]}
              testID="mine-mast-ai-assist"
            >
              <Text style={styles.actionText}>{props.icon(props.quickAdd.aiAssist.glyph)}</Text>
              <Text style={styles.actionText}>{props.quickAdd.aiAssist.label}</Text>
            </Pressable>
          )}
        </>
      )}

      {settings !== undefined && <Pressable
        role="link"
        accessibilityLabel={settings.label}
        title={settings.label}
        onPress={() => props.onNavigate(settings.href)}
        onHoverIn={() => setSettingsHovered(true)}
        onHoverOut={() => setSettingsHovered(false)}
        style={[styles.iconOnlyBtn, settingsHovered && styles.actionBtnGhostHover]}
        testID="mine-mast-settings"
      >
        <Text style={styles.iconOnlyGlyph}>{props.icon(settings.glyph)}</Text>
      </Pressable>}
    </View>
  );
}
