/**
 * The source guard for the phone's calendars (L3, L4, L5 of
 * dev-docs/2026-09-25-phone-device-calendars.md): read-only, in memory, and
 * nowhere else. Comments are stripped before scanning, so a sentence naming a
 * forbidden call can neither pass nor fail it.
 *
 * ⚠️ STRIPPED BY TYPESCRIPT, NOT A REGEX: a string like `'*' + '/*'` (an Accept
 * header) opens a "comment" for a regex stripper and hides real code after it.
 * The parser knows strings, templates and regex literals; its printer drops
 * every comment and keeps every import and call.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const MOBILE = fileURLToPath(new URL('../../../', import.meta.url));
const REPO = join(MOBILE, '../../');

const PRINTER = ts.createPrinter({ removeComments: true });
const withoutComments = (source: string, path: string): string =>
  PRINTER.printFile(ts.createSourceFile(path, source, ts.ScriptTarget.Latest, false, path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS));

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);

    if (name === 'node_modules' || name === '__tests__' || name === 'generated') return [];
    if (statSync(path).isDirectory()) return sources(path);

    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const code = (path: string): string => withoutComments(readFileSync(path, 'utf8'), path);
/** `from '…'`, a bare `import '…'`, a dynamic `import('…')` and `require('…')`. */
const imports = (source: string): string[] => [...source.matchAll(/(?:from|import\s*\(?|require\s*\()\s*['"]([^'"]+)['"]/g)].map((match) => match[1]!);
const at = (name: string): string => join(MOBILE, 'src/ui', name);

const APP = sources(join(MOBILE, 'src'));
const FILES = ['deviceCalendar.ts', 'deviceEvents.ts', 'useDeviceEvents.ts'].map(at);

describe('the phone calendars stay read-only and on the phone', () => {
  it('scans a real file list', () => {
    expect(APP.length).toBeGreaterThan(50);
    expect(APP).toEqual(expect.arrayContaining([...FILES, at('deviceCalendarMark.ts')]));
  });

  it('has expo-calendar imported by deviceCalendar.ts alone', () => {
    const importers = APP.filter((path) => imports(code(path)).some((name) => name === 'expo-calendar' || name.startsWith('expo-calendar/')));

    expect(importers.map((path) => relative(MOBILE, path))).toEqual(['src/ui/deviceCalendar.ts']);
  });

  it('calls no calendar write from the adapter', () => {
    const adapter = code(at('deviceCalendar.ts'));

    expect(adapter).toContain('getEventsAsync');
    expect(adapter.match(/\b(create|update|delete|save|remove|edit)[A-Z]\w*/g) ?? []).toEqual([]);
    // The system view opens with Edit hidden.
    expect(adapter).toMatch(/openEventInCalendarAsync\([^;]*allowsEditing: false/);
  });

  it('strips comments without being fooled by a string that looks like one', () => {
    const stripped = withoutComments("const accept = '*/*';\n// gone\nexport const kept = 1; /* gone too */", 'x.ts');

    expect(stripped).toContain('kept');
    expect(stripped).not.toContain('gone');
    // Everything after `Accept: '*/*'` survives: the header's own neighbours, then the next export.
    expect(code(join(MOBILE, 'src/ui/task-attachment-open.ts'))).toMatch(/Authorization[\s\S]*TENANT_HEADER[\s\S]*mimeType/);
  });

  it('catches a dynamic import too', () => {
    expect(imports(withoutComments("const x = await import('expo-calendar');", 'x.ts'))).toEqual(['expo-calendar']);
  });

  it('is used by exactly the known files, so a new consumer must be looked at', () => {
    const everything = [...APP, ...sources(join(REPO, 'packages'))];
    const users = everything.filter((path) => imports(code(path)).some((name) => /(^|\/)(useDeviceEvents|deviceEvents|deviceCalendar|deviceCalendarMark)$/.test(name)));

    expect(users.map((path) => relative(MOBILE, path)).sort()).toEqual([
      'src/ui/deviceCalendar.ts', 'src/ui/deviceCalendarMark.ts',
      'src/ui/screens/CalendarScreen.tsx', 'src/ui/screens/HomeScreen.tsx', 'src/ui/screens/PhoneCalendarsScreen.tsx', 'src/ui/screens/PlanDayScreen.tsx',
      'src/ui/screens/calendarEvents.ts',
      // The daily note's header: the day's device events read for one day, through the same hook, drawn and never stored.
      'src/ui/sheets/NoteJournalHeader.tsx',
      'src/ui/useDeviceEvents.ts',
    ]);
  });

  it('keeps events off the store, the disk, the wire and the log', () => {
    for (const path of FILES) {
      const source = code(path);

      expect(imports(source).filter((name) => /core\/store|expo-sqlite|expo-file-system|core\/wire/.test(name)), path).toEqual([]);
      expect(source, path).not.toMatch(/console\./);
    }
  });

  it('has only deviceCalendarMark.ts touch marks', () => {
    const touching = APP.filter((path) => {
      const source = code(path);

      return /device_calendars|DEVICE_CALENDARS_MARK/.test(source) && /\b(readMark|writeMark)\b/.test(source);
    });

    expect(touching.map((path) => relative(MOBILE, path))).toEqual(['src/ui/deviceCalendarMark.ts']);
  });

  it('is imported by nothing under the widget, the session or packages/', () => {
    const outside = [...sources(join(MOBILE, 'src/ui/widget')), ...sources(join(MOBILE, 'src/session')), ...sources(join(REPO, 'packages'))];

    expect(outside.length).toBeGreaterThan(20);
    for (const path of outside) {
      expect(imports(code(path)).filter((name) => /deviceCalendar|deviceEvents|useDeviceEvents/.test(name)), path).toEqual([]);
    }
  });
});
