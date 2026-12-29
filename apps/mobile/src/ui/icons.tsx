/**
 * The icon set, named by what it means rather than by what it draws.
 *
 * ⚠️ ONE LIBRARY, AND THE APP NEVER IMPORTS IT DIRECTLY. The first cut drew the
 * rail with typographic characters — `⌂ ☰ ▦ ↻` — which are not an icon set at
 * all: each comes from whichever font happened to have that codepoint, so they
 * sat at four different weights and four different optical sizes on one bar,
 * and none of them could be filled when its tab was on. Phosphor is one family
 * drawn at one grid; naming the roles here is what stops the next screen
 * reaching for a fifth character.
 *
 * ⚠️ AND THE WEIGHT CARRIES THE STATE. `regular` is the resting stroke and
 * `fill` is the selected one, which reads at a glance on a bar somebody looks
 * at for a tenth of a second — the thing a colour change alone does not do for
 * a reader who cannot easily tell this accent from this grey.
 */

import React from 'react';
import {
  ArrowsClockwise, ArrowCounterClockwise, Buildings, CalendarBlank, CalendarDots, ChatCircle, CaretDown, CaretLeft, CaretRight, CaretUp, Check, CloudSlash,
  Diamond,
  DotsThree, Flag, FunnelSimple, House, ListChecks, MagnifyingGlass, NotePencil, PaperPlaneTilt,
  Paperclip, Plus,
  PushPin,
  PushPinSlash,
  Question,
  Bell, Export, Eye, EyeSlash, Gear, SquaresFour, Target, Trash, Tray, User, Users, X,
  CheckSquare, Checks, Link,
  At, Code, Highlighter, Image, Keyboard, ListBullets, ListNumbers, Quotes, TreeStructure,
  TextB, TextHOne, TextHThree, TextHTwo, TextItalic, TextStrikethrough, TextUnderline,
  Alarm,
  Backspace, CaretDoubleUp, Clock, CloudArrowUp, Equals, Hourglass, Lightning, Moon, Repeat, Stack, Sun, Tag,
  TextAlignLeft,
  HandPalm, ArrowLineRight, ArrowsOut, ArrowsIn,
  CalendarCheck, ChartBar, Sparkle,
  Archive, Copy, Key, Lock, Warning, BookmarkSimple, Folder, Stop,
  type Icon, type IconProps, type IconWeight,
} from 'phosphor-react-native';

import { colour } from './theme';

/**
 * ⚠️ 24 IS THE RAIL, 18 IS INLINE, 14 IS A GLYPH INSIDE SOMETHING ELSE. Three
 * sizes, because a set with a size per call site is a set that drifts — and the
 * bar's icons were 15px, which is what a body-text glyph is and about
 * two-thirds of what a tab bar wants. `tick` is the sub-task mark INSIDE a
 * completion ring, whose inside is 17px on a row.
 */
export const ICON = { rail: 26, inline: 18, tiny: 14, tick: 11 } as const;

export type IconName =
  | 'home' | 'mine' | 'inbox' | 'search' | 'more'
  | 'back' | 'forward' | 'close' | 'expand' | 'collapse' | 'tick' | 'milestone' | 'sync' | 'add' | 'when'
  | 'board' | 'workspace' | 'priority' | 'send' | 'pin' | 'unpin' | 'person' | 'attach' | 'notes'
  | 'offline' | 'filter' | 'bin' | 'share' | 'reveal' | 'conceal' | 'readAll' | 'comment'
  // `TaskActions`' and the drawer's rows.
  | 'checklist' | 'link'
  // The full-page description editor's bar (`editor/EditorToolbar.tsx`).
  | 'hideKeyboard' | 'mention' | 'heading1' | 'heading2' | 'heading3' | 'bold' | 'italic' | 'underline' | 'highlight' | 'strike'
  | 'list' | 'numberedList' | 'quote' | 'code' | 'subtask'
  // The drawer's comment composer (`DrawerSheet`).
  | 'photo' | 'lock'
  // The shared quick-add box's, which names Font Awesome marks — see `CaptureSheet`'s `QUICK_ADD_ICONS`.
  | 'label' | 'section' | 'note' | 'erase' | 'time' | 'length' | 'repeat' | 'day' | 'evening' | 'upload'
  | 'urgent' | 'high' | 'medium'
  // Focus — a target, not a clock: a clock already reads as a reminder or a time.
  | 'focus'
  // The Settings destination (`nav.ts`), today's More screen.
  | 'settings'
  // The When sheet's reminder row (TickTick-style picker, `sheets/WhenSheet.tsx`).
  | 'alarm'
  // The drawer's header — the reader's own follow (fix round, owner change).
  | 'follow' | 'waitingFor' | 'waitingOnThis'
  // The drawer's redesigned field rows (D-phone-redesign): the followers
  // row's own icon — plural people, never `person` (the assignee's, one face).
  | 'people'
  // The opt-in Habits and Stats tabs (mobile web-parity C).
  | 'habits' | 'stats'
  // Plan with AI's row in a board's and My tasks' `⋯`.
  | 'ai'
  // A note sheet's expand button.
  | 'fullScreen' | 'exitFullScreen'
  // The bin's own row/bulk-bar acts (`BinScreen.tsx`) — restoring a task back
  // out, and the "no second chance" note under the list.
  | 'restore' | 'noResults'
  // The tick's own sub-task glyph (`SUBTASK_TICK_GLYPH`) — same mark as `mine`.
  | 'subtasks'
  // The space settings panes' own marks (`faGlyph.ts`) that nothing above draws.
  | 'archive' | 'copy' | 'key' | 'warning'
  // My tasks' header Views control.
  | 'views'
  // A note's Move to folder (the Notes screen's swipe, row menu and bulk bar).
  | 'folder'
  // Close the day's run row: stop the clock (`faGlyph`'s `stop`).
  | 'stop'
  // Plan's Waiting "Next 7 days" tab (`faGlyph`'s `calendar-week`), beside No date's blank `when`.
  | 'week'
  // Home's Needs you lens.
  | 'needsYou';

const ICONS: Record<IconName, Icon> = {
  readAll: Checks,
  comment: ChatCircle,
  checklist: CheckSquare, link: Link,
  hideKeyboard: Keyboard, mention: At, heading1: TextHOne, heading2: TextHTwo, heading3: TextHThree,
  bold: TextB, italic: TextItalic, underline: TextUnderline, highlight: Highlighter, strike: TextStrikethrough,
  list: ListBullets, numberedList: ListNumbers, quote: Quotes, code: Code, subtask: TreeStructure,
  photo: Image,
  lock: Lock,
  home: House,
  mine: ListChecks,
  inbox: Tray,
  search: MagnifyingGlass,
  more: DotsThree,
  back: CaretLeft,
  forward: CaretRight,
  close: X,
  expand: CaretDown,
  // ⚠️ A SECOND CARET RATHER THAN THE FIRST ONE ROTATED. `@piju/ui`'s `Style`
  // admits no `transform` array (`FoldCard.tsx`'s own note on the same trade),
  // so a card's fold mark swaps glyph instead of turning — up while open,
  // down while shut, which is the reading either way.
  collapse: CaretUp,
  tick: Check,
  milestone: Diamond,
  sync: ArrowsClockwise,
  add: Plus,
  when: CalendarBlank,
  board: SquaresFour,
  // ⚠️ A BUILDING, NOT A PEOPLE GLYPH. A workspace is the billing subject and
  // reads on screen as the company; a group of figures would be the TEAM, which
  // is a different thing one level down and has its own roster.
  workspace: Buildings,
  priority: Flag,
  send: PaperPlaneTilt,
  pin: PushPin,
  unpin: PushPinSlash,
  person: User,
  attach: Paperclip,
  notes: NotePencil,
  habits: CalendarCheck,
  stats: ChartBar,
  ai: Sparkle,
  // ⚠️ A CLOUD, NOT A CROSSED-OUT WIFI BAR. What this app knows is that the
  // SERVER did not answer — which is also true on full signal behind a captive
  // portal, and false on no signal at all if the answer was already cached. The
  // glyph says the thing that is actually the case.
  offline: CloudSlash,
  // ⚠️ A FUNNEL, WHICH IS WHAT EVERY LIST IN EVERY APP USES FOR THIS. A glyph
  // people already read is worth more here than one that fits the set better.
  filter: FunnelSimple,
  // ⚠️ "BIN", NOT "TRASH" — the product says bin everywhere it says it at all
  // ("Boards in the bin", "Binned an orphaned board"), and a glyph named for
  // the other dialect is a name somebody has to translate every time they read it.
  bin: Trash,
  // ⚠️ THE BOX WITH THE ARROW LEAVING IT, which is the glyph both platforms
  // use for this — iOS draws it on the share sheet's own button and Android on
  // its share target. A paper plane would be "send", which is a different act.
  share: Export,
  /** A password's own eye: shown is `reveal`, hidden is `conceal`. */
  reveal: Eye,
  conceal: EyeSlash,
  label: Tag, section: Stack, note: TextAlignLeft, erase: Backspace, time: Clock, length: Hourglass,
  repeat: Repeat, day: Sun, evening: Moon, upload: CloudArrowUp, urgent: Lightning, high: CaretDoubleUp, medium: Equals,
  focus: Target,
  settings: Gear,
  alarm: Alarm,
  // Owner reversal (fix round): back to the bell. On web/desktop the eye
  // means "who can see this task" (`reveal`/`conceal`, above) — a follow
  // toggle drawn the same way reads as that, not "notify me of changes".
  follow: Bell,
  people: Users,
  // Blocked by and Blocks: their own glyphs, not the task link's.
  waitingFor: HandPalm, waitingOnThis: ArrowLineRight,
  fullScreen: ArrowsOut, exitFullScreen: ArrowsIn,
  restore: ArrowCounterClockwise,
  noResults: Question,
  subtasks: ListChecks,
  archive: Archive, copy: Copy, key: Key, warning: Warning, views: BookmarkSimple, folder: Folder, stop: Stop, week: CalendarDots,
  needsYou: HandPalm,
};

export interface GlyphProps extends IconProps {
  name: IconName;
  /** Set by a `props.icon()` host: a native Text lifts it beside its label in the label's colour, size and weight. */
  inlineIcon?: boolean;
}

export function Glyph({ name, size = ICON.inline, color = colour.inkSoft, weight = 'regular', inlineIcon: _inline, ...rest }: GlyphProps): React.ReactElement {
  const Drawn = ICONS[name];

  return <Drawn size={size} color={color} weight={weight as IconWeight} {...rest} />;
}
