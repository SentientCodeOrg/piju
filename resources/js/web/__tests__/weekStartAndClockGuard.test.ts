/**
 * §8 of dev-docs/2026-09-25-week-start-and-time-format.md — the TS half.
 * {@see WeekStartAndClockGuardTest} is the PHP half.
 *
 * ⚠️ SHAPE, IDENTICAL TO THE PHP GUARD'S OWN RULE. Exemptions are
 * `path => [expected hit count, reason]`. A new hit in an exempt file fails,
 * and so does a count that DROPS — the stale exemption goes, never gets
 * lowered. Every exemption below names either a plan decision (D6/D10/D13,
 * or §4's "stay 24h" list) or a mechanical necessity (a wire-shape trim, the
 * file that IS the reference implementation, a phone/desktop site not owned
 * by this session).
 *
 * ⚠️ FOUR PATTERNS, SAME AS THE PLAN'S OWN LIST:
 *   - Definitions: `function monthGrid|weekStart` OUTSIDE `packages/core/when/`.
 *   - Clock APIs: `toLocaleTimeString`, `toTimeString`, `hour12`, `hourCycle`
 *     and `hour: '2-digit'|'numeric'` OUTSIDE `core/when/{clock,time}.ts`.
 *   - Clock slices: `.slice(11, 16)`, `.slice(0, 5)`, `substring(0, 5)`.
 *   - Weekday order: `getDay() + 6`; a Monday-first header/disc array, named
 *     (`['Mon', 'Tue'`) or numbered (`[1, 2, 3, 4, 5, 6, 7]`).
 *
 * ⚠️ TESTS EXCLUDED, `.tsx`/`.ts` ONLY, `node_modules` PRUNED. Reads with
 * plain `fs`/`path` rather than Vite's `import.meta.glob` — the tree this
 * scans spans four workspaces (`resources/js`, `packages/core`,
 * `packages/ui`, `apps/desktop/src`, `apps/mobile/src`), most of them
 * outside this project's own Vite root, and this test only ever needs the
 * files' TEXT, never to execute them.
 *
 * ⚠️ ACCEPTANCE (mutations reported, at once) is the describe block at the
 * foot of this file, over synthetic snippets — the same reason the PHP
 * guard keeps its own acceptance in a separate `GuardDetectorTest`: proving
 * the matcher catches a defect belongs on a snippet built to have one, not
 * on a real file this test also has to keep green.
 *
 * Run with:
 *   npm run test:web -- weekStartAndClockGuard
 */

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { withoutComments } from './sourceText';

const ROOT = path.resolve(__dirname, '../../../../');

const SCAN_DIRS = ['resources/js', 'packages/core', 'packages/ui', 'apps/desktop/src', 'apps/mobile/src'];

/** Every `.ts`/`.tsx` file under a directory, tests excluded — sorted, the same rule `phpFilesUnder()` keeps on the PHP side. */
function sourceFilesUnder(root: string): string[] {
  const found: string[] = [];

  function walk(dir: string): void {
    let entries: fs.Dirent[];

    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;

      const full = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        if (entry.name === '__tests__') continue;
        walk(full);
      } else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.test.tsx')) {
        found.push(full);
      }
    }
  }

  walk(root);

  return found.sort();
}

const CORE_WHEN = 'packages/core/when/';
const CLOCK_API_EXEMPT_FILES = new Set(['packages/core/when/clock.ts', 'packages/core/when/time.ts']);

function isDefinitionExempt(rel: string): boolean {
  return rel.startsWith(CORE_WHEN);
}

function isClockApiExempt(rel: string): boolean {
  return CLOCK_API_EXEMPT_FILES.has(rel);
}

/** A `function monthGrid|weekStart` definition — the plan's own "one implementation" rule. */
export function definitionHits(line: string): boolean {
  return /\bfunction\s+(monthGrid|weekStart)\b/.test(line);
}

/** `toLocaleTimeString`/`toTimeString`/`hour12`/`hourCycle`/`hour: '2-digit'|'numeric'`/`timeStyle`/a time-shaped `toLocaleString`. */
export function clockApiHits(line: string): boolean {
  if (/\btoLocaleTimeString\b/.test(line)
    || /\btoTimeString\b/.test(line)
    || /\bhour12\b/.test(line)
    || /\bhourCycle\b/.test(line)
    || /\bhour\s*:\s*['"](2-digit|numeric)['"]/.test(line)
    || /\btimeStyle\b/.test(line)) {
    return true;
  }

  // `toLocaleString` is fine for a date/number; it is a clock hit only when
  // the same line also names an hour/minute/timeStyle option.
  return /\btoLocaleString\s*\(/.test(line)
    && (/\bhour\s*:/.test(line) || /\bminute\s*:/.test(line) || /\btimeStyle\s*:/.test(line));
}

/** `.slice(11, 16)`, `.slice(0, 5)`, `.substring(0, 5)` — the three shapes that read a clock off a longer string by hand. */
export function clockSliceHits(line: string): boolean {
  return /\.slice\(\s*11\s*,\s*16\s*\)/.test(line)
    || /\.slice\(\s*0\s*,\s*5\s*\)/.test(line)
    || /\.substring\(\s*0\s*,\s*5\s*\)/.test(line);
}

/** `getDay() + 6` — the raw JS-Sunday-to-ISO-Monday sum, done again instead of calling `weekdayOf()`. */
export function weekdayGetDayHits(line: string): boolean {
  return /getDay\(\)\s*\+\s*6/.test(line);
}

/** A Monday-first header/disc array, spelt with names or with the seven ISO numbers. */
export function weekdayOrderArrayHits(line: string): boolean {
  return /\[\s*['"]Mon['"]\s*,\s*['"]Tue['"]/.test(line)
    || /\[\s*1\s*,\s*2\s*,\s*3\s*,\s*4\s*,\s*5\s*,\s*6\s*,\s*7\s*\]/.test(line);
}

/** Is this the last dotted/optional segment of a wire or view field name a bare clock — `time`, `hhmm`, `dueTime`, or the snake_case wire shapes `due_time`/`start_time`/`x_time`? */
function looksLikeClockField(lastSegment: string): boolean {
  return lastSegment === 'hhmm'
    || lastSegment === 'time'
    || /^[a-z][a-zA-Z0-9]*Time$/.test(lastSegment)
    || /^[a-z][a-z0-9]*_time$/.test(lastSegment);
}

/**
 * A JSX text child that is a bare clock — `{hhmm}`, `{…Time}`, `{…time}`,
 * or a snake_case wire field (`{x.due_time}`, `{x.start_time}`) — never a
 * prop/attribute value (`prop={expr}`) and never a template literal
 * (`` `${expr}` ``), both of which also spell `{expr}` but are not a
 * rendered clock. Also catches the same field on either arm of a ternary
 * (`{cond ? a.time : b.time}`), since a conditional child is still a
 * rendered clock either way it resolves. Only meaningful in `.tsx`.
 */
export function bareClockJsxHits(line: string): string[] {
  const found: string[] = [];
  const re = /\{\s*([A-Za-z_$][\w$.?!\[\]]*)\s*\}/g;
  let match: RegExpExecArray | null;

  while ((match = re.exec(line)) !== null) {
    const before = line[match.index - 1];

    if (before === '=' || before === '$') continue;

    const expr = match[1];
    const lastSegment = expr.split(/[.?![\]]/).filter(Boolean).pop() ?? expr;

    if (looksLikeClockField(lastSegment)) {
      found.push(expr);
    }
  }

  // A ternary JSX child spanning `{ cond ? a.time : b.time }` — each arm
  // checked the same way, since `{expr}`'s single-identifier capture above
  // never matches a `? :` expression. The condition itself is restricted to
  // a plain (possibly negated/dotted) boolean — no `=` — so a string-switch
  // choosing between two UI COPY labels (`kind === 'time' ? labelA : labelB`)
  // is not mistaken for a rendered clock; and it must not be a prop value
  // (`prop={cond ? a.time : b.time}`), same guard as the single-value case.
  const ternaryRe = /\{[^{}=]*\?[^{}:]*?([A-Za-z_$][\w$.?!\[\]]*)\s*:\s*([A-Za-z_$][\w$.?!\[\]]*)[^{}]*\}/g;
  let ternaryMatch: RegExpExecArray | null;

  while ((ternaryMatch = ternaryRe.exec(line)) !== null) {
    const before = line[ternaryMatch.index - 1];
    if (before === '=' || before === '$') continue;

    for (const expr of [ternaryMatch[1], ternaryMatch[2]]) {
      const lastSegment = expr.split(/[.?![\]]/).filter(Boolean).pop() ?? expr;
      if (looksLikeClockField(lastSegment) && !found.includes(expr)) {
        found.push(expr);
      }
    }
  }

  return found;
}

/**
 * A template literal that JOINS two or more interpolations where at least
 * one is a clock field — `` `${wire.due} ${wire.time}` `` — the shape a
 * bare `{hhmm}` sweep misses because `bareClockJsxHits` deliberately skips
 * anything preceded by `$` (a template interpolation).
 */
export function templateLiteralClockJoinHits(line: string): boolean {
  const backtickRe = /`([^`]*)`/g;
  let match: RegExpExecArray | null;

  while ((match = backtickRe.exec(line)) !== null) {
    const body = match[1];
    const interpolations = [...body.matchAll(/\$\{\s*([A-Za-z_$][\w$.?!\[\]]*)\s*\}/g)];

    if (interpolations.length < 2) continue;

    const hasClockField = interpolations.some((m) => {
      const expr = m[1];
      const lastSegment = expr.split(/[.?![\]]/).filter(Boolean).pop() ?? expr;
      return looksLikeClockField(lastSegment);
    });

    if (hasClockField) return true;
  }

  return false;
}

/**
 * An import statement's own specifier list is not code — `{ clockTime }` in
 * `import { clockTime } from '@piju/core/when/format';` reads, to
 * {@link bareClockJsxHits}, exactly like a JSX child `{clockTime}` naming the
 * same field. Blanked here (multi-line included, `[^}]` spans a newline on
 * its own — no `s` flag needed) so a caller never has to fold its own import
 * onto one line to dodge the guard.
 */
export function withoutImports(code: string): string {
  return code.replace(/import\s+(?:[\w$]+\s*,\s*)?(?:type\s+)?\{[^}]*\}\s*from\s*['"][^'"]+['"];?/g, '');
}

interface Scanned {
  hits: Record<string, number>;
}

function scan(): Scanned {
  const hits: Record<string, number> = {};

  for (const dir of SCAN_DIRS) {
    for (const file of sourceFilesUnder(path.join(ROOT, dir))) {
      const rel = path.relative(ROOT, file).split(path.sep).join('/');
      const code = withoutImports(withoutComments(fs.readFileSync(file, 'utf8')));
      let count = 0;

      for (const line of code.split('\n')) {
        if (!isDefinitionExempt(rel) && definitionHits(line)) count++;
        if (!isClockApiExempt(rel) && clockApiHits(line)) count++;
        if (clockSliceHits(line)) count++;
        if (weekdayGetDayHits(line)) count++;
        if (weekdayOrderArrayHits(line)) count++;
      }

      if (rel.endsWith('.tsx')) {
        for (const line of code.split('\n')) {
          count += bareClockJsxHits(line).length;
        }
      }

      for (const line of code.split('\n')) {
        if (templateLiteralClockJoinHits(line)) count++;
      }

      if (count > 0) hits[rel] = count;
    }
  }

  return { hits };
}

describe('the scan finds something so its matcher is proved live', () => {
  it('is not empty', () => {
    expect(Object.keys(scan().hits)).not.toEqual([]);
  });
});

describe('every week-start and clock site is accounted for', () => {
  it('matches the counted exemption table exactly', () => {
    // ⚠️ EVERY EXEMPTION NAMES WHY — see this file's own top docblock.
    const exemptions: Record<string, [number, string]> = {
      // ---------------------------------------------------------- packages/core
      'packages/core/view/habits.ts': [
        1,
        "the 'every day' fallback schedule, [1..7] as DATA (every ISO weekday kept), never a "
          + 'display header order — D13: habits stay ISO.',
      ],
      'packages/core/when/format.ts': [
        1,
        'WEEKDAYS_SHORT is the ISO name table itself, indexed 0-6 by weekdayOf() — callers '
          + "reorder for display (ScheduleRepeat.tsx's own weekOrder, etc.); this table doesn't.",
      ],
      'packages/core/when/time.ts': [
        1,
        "timeOf()'s private slice trims a stored H:i:s wire value to H:i — the canonical trim, "
          + 'never a displayed label.',
      ],
      'packages/core/when/reminder.ts': [
        1,
        "offsetAt()'s h23 formatToParts reads a zone's wall-clock fields back to compute its UTC "
          + 'offset for scheduling — arithmetic, never a displayed label.',
      ],

      // ----------------------------------------------------------- packages/ui
      'packages/ui/components/app/ActivityRow.tsx': [
        2,
        "line.time/bundle.time are ActivityScreen.php's own already-clock-formatted labels "
          + "(it prefers TaskActivityFeed's clockOf() label over the raw substr fallback) — "
          + 'localised server-side, plan §4.',
      ],
      'packages/ui/components/app/HabitsView.tsx': [
        3,
        "two are the 'every day' fallback schedule (see core/view/habits.ts's identical shape); "
          + 'the third is draft.reminders.slice(0, 5) — an ARRAY slice (first five reminders), '
          + 'not a time string.',
      ],
      'packages/ui/components/app/mine/MineCalendarChip.tsx': [
        2,
        'chipTime is `clockLabel(chip.time, props.clock)`, computed one line above both call '
          + 'sites — already localised, not the bare `chip.time` the name pattern assumes.',
      ],
      'packages/ui/components/app/quickAdd/quickAddCalc.ts': [
        1,
        'a thin wrapper over `@piju/core/when/calendar`\'s monthGrid, not a second '
          + "implementation — kept because tests/js's `new Function` harness cannot run a bare "
          + '`export … from` re-export (see this file\'s own docblock).',
      ],
      'packages/ui/components/system/AiUsageView.tsx': [
        1,
        'row.usdAllTime is a money all-time total, not a clock — the name pattern only, no '
          + 'clock semantics.',
      ],

      // -------------------------------------------------------- resources/js
      'resources/js/web/app/home/glance.ts': [
        1,
        "minutesIn()'s Intl.DateTimeFormat reads the hour and minute as NUMBERS in the reader's own "
          + 'zone (hourCycle h23 so the parts are unambiguous) to get minutes since midnight — it '
          + 'never draws a label; glanceLines() draws through clockLabel() with the reader\'s clock.',
      ],
      'resources/js/web/app/mine/useMineAgendaCompose.ts': [
        1,
        'storedTime trims a stored block.start_time wire value (H:i:s) to H:i for the compose '
          + 'draft — never a displayed label.',
      ],
      'resources/js/web/app/plan/ClockHost.tsx': [
        2,
        "dueBeforeDrop()'s `{ date: chip.due ?? null, time: chip.time ?? null }` is the wire "
          + "pair Undo writes back — an object literal whose `??` reads as a ternary, never a displayed label.",
      ],
      'resources/js/web/screens/App/Plan.tsx': [
        2,
        "the due map's `{ date: row.dueDate ?? null, time: row.dueTime ?? null }` is the wire "
          + "pair a move/Undo writes — an object literal whose `??` reads as a ternary, never a displayed label.",
      ],
      'resources/js/web/chrome/BlockRepeatDialogHost.tsx': [
        1,
        'the ISO-order NAME source array (Monday-first, as its own docblock documents) — '
          + "BlockRepeatDialog.tsx's own weekOrder reorders it for display via weekdayNames[iso - 1].",
      ],
      'resources/js/web/schedule/picker.ts': [
        3,
        "isoWeekdayOf()'s getDay()+6 is ISO weekday NUMBERING, not a week start (the same "
          + "distinction the PHP guard's PlannerController exemption makes for format('N') >= 5); "
          + 'monthGrid() is a thin wrapper over `@piju/core/when/calendar`, kept for the same '
          + "tests/js harness reason as quickAddCalc.ts's; timeOf()'s private slice trims a wire "
          + 'H:i:s value to H:i.',
      ],

      // ------------------------------------------- phone/desktop (their sessions, §6)
      // Every desktop site named in the plan's §6 checklist is now bound to
      // `apps/desktop/src/region.ts` (first/clock) — see that session's own
      // handoff. `ReleasePanel.tsx`, `screens/localProjection.ts`,
      // `views/Activity.tsx`, `views/DesktopTaskPanel.tsx` and
      // `views/mineCalendarPlan.ts` dropped to zero and are no longer listed
      // here (a stale exemption is deleted, never lowered). `MineCalendar.tsx`
      // and `TaskSchedule.tsx`'s own one-line `import { clockTime } from
      // '@piju/core/when/format';` is not a hit either — {@link withoutImports}
      // blanks an import statement's specifier list before the scan, so it
      // never reads as a JSX-brace `{clockTime}`.
      'apps/desktop/src/views/BlockRepeatDesktopDialog.tsx': [
        1,
        "the ISO-order NAME source array, the desktop twin of BlockRepeatDialogHost.tsx's — "
          + "BlockRepeatDialog.tsx's own weekOrder reorders it for display via weekdayNames[iso - 1].",
      ],
      'apps/desktop/src/views/Plan.tsx': [
        2,
        "the Undo snapshot `{ due_date: …, due_time: clockTime(card.dueTime ?? null) }` is the wire "
          + "pair written back — an object literal whose `??` reads as a ternary, never a displayed label.",
      ],
    };

    const expected: Record<string, number> = {};

    for (const [rel, [count]] of Object.entries(exemptions)) {
      expected[rel] = count;
    }

    const seen = scan().hits;

    expect(seen, 'A path is new, missing, or its count moved. A NEW path needs an exemption with '
      + 'a reason (or a real fix); a count that DROPPED means the stale exemption should be '
      + 'deleted, not lowered.').toEqual(expected);
  });
});

// ---------------------------------------------------------------- acceptance

/**
 * Acceptance, on synthetic snippets rather than real files — the same split
 * the PHP guard keeps between {@see WeekStartAndClockGuardTest} (the table)
 * and {@see WeekStartAndClockGuardDetectorTest} (the proof the matcher
 * catches a real mistake). Every mutation below is reported.
 */
describe('the matchers catch a realistic mutation', () => {
  it('a toLocaleTimeString in a Tier A view', () => {
    const line = "return new Date(2000, 0, 1, h, m).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });";

    expect(clockApiHits(line)).toBe(true);
  });

  it('a hard-coded Monday-first header, spelt with names', () => {
    const line = "const HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];";

    expect(weekdayOrderArrayHits(line)).toBe(true);
  });

  it('a hard-coded Monday-first header, spelt with the seven ISO numbers', () => {
    const line = 'const ORDER = [1, 2, 3, 4, 5, 6, 7];';

    expect(weekdayOrderArrayHits(line)).toBe(true);
  });

  it('a raw slice(11, 16) reading a clock off an instant', () => {
    const line = "time: entry.at.slice(11, 16),";

    expect(clockSliceHits(line)).toBe(true);
  });

  it('a raw slice(0, 5) reading a clock off a wire value', () => {
    const line = "time: card.dueTime?.slice(0, 5) ?? null,";

    expect(clockSliceHits(line)).toBe(true);
  });

  it('a second monthGrid, outside packages/core/when/', () => {
    const line = 'export function monthGrid(year: number, month: number): Cell[] {';

    expect(definitionHits(line)).toBe(true);
    expect(isDefinitionExempt('resources/js/web/somewhere/else.ts')).toBe(false);
  });

  it('the same monthGrid, INSIDE packages/core/when/, is not a hit', () => {
    expect(isDefinitionExempt('packages/core/when/calendar.ts')).toBe(true);
  });

  it('a bare {hhmm} JSX child', () => {
    expect(bareClockJsxHits('<Text>{hhmm}</Text>')).toEqual(['hhmm']);
  });

  it('a bare {task.dueTime} JSX child', () => {
    expect(bareClockJsxHits('<Text>{task.dueTime}</Text>')).toEqual(['task.dueTime']);
  });

  it('does not flag a prop value carrying the same name', () => {
    expect(bareClockJsxHits('<Field value={dueTime} />')).toEqual([]);
  });

  it('does not flag a template-literal interpolation', () => {
    expect(bareClockJsxHits('const s = `${wire.time}`;')).toEqual([]);
  });

  it('a raw getDay() + 6 sum', () => {
    expect(weekdayGetDayHits('return ((date.getDay() + 6) % 7) + 1;')).toBe(true);
  });

  it("an import specifier reads like a JSX child to the raw matcher — withoutImports is what actually clears it", () => {
    const line = "import { clockTime } from '@piju/core/when/format';";
    // The matcher alone cannot tell an import from a JSX child: this is the false positive the fix removes upstream.
    expect(bareClockJsxHits(line)).toEqual(['clockTime']);
    expect(withoutImports(line).trim()).toBe('');
  });

  it('withoutImports strips a multi-line import the same way', () => {
    const code = "import {\n  clockTime,\n} from '@piju/core/when/format';\nconst x = 1;";
    expect(withoutImports(code)).not.toContain('clockTime');
    expect(withoutImports(code)).toContain('const x = 1;');
  });

  it('withoutImports never touches a real JSX child outside any import', () => {
    const code = "import { clockTime } from '@piju/core/when/format';\n<Text>{clockTime}</Text>";
    const stripped = withoutImports(code);
    expect(stripped).toContain('{clockTime}');
    expect(bareClockJsxHits(stripped.split('\n').find(line => line.includes('<Text>'))!)).toEqual(['clockTime']);
  });
});
