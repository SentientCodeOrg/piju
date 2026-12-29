import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { faGlyph } from '../faGlyph';

const root = fileURLToPath(new URL('../../../../../', import.meta.url));
const dirs = ['packages/ui/components/app/spaceSettings', 'resources/js/ui/app/spaceSettings'];
// What the phone mounts of the plan: its components and the three review modals.
const planFiles = [
  ...['PlanBacklog', 'PlanBacklogRow', 'PlanStepper', 'PlanCapacity', 'PlanWeekStrip', 'PlanCloseModal', 'PlanWeekOpenModal', 'PlanWeekCloseModal']
    .map((name) => `packages/ui/components/app/plan/${name}.tsx`),
  'resources/js/ui/app/plan/PlanBacklogTabs.tsx',
];

describe('faGlyph', () => {
  it('reads the name through any style prefix, and draws length for an unknown one', () => {
    expect(faGlyph('fas fa-plus')).toBe('add');
    expect(faGlyph('fa-solid fa-xmark')).toBe('close');
    expect(faGlyph('fa-circle-check')).toBe('tick');
    expect(faGlyph('fas fa-chevron-right')).toBe('forward');
    expect(faGlyph('fa-nothing-here')).toBe('length');
  });

  it('maps every fa-* name the settings panes draw, and the server-sent tab names', () => {
    const names = new Set<string>();

    for (const dir of dirs) {
      for (const file of readdirSync(root + dir).filter((one) => one.endsWith('.tsx'))) {
        for (const [, name] of readFileSync(`${root}${dir}/${file}`, 'utf8').matchAll(/'(fa-[a-z0-9-]+)'/g)) names.add(name);
      }
    }
    for (const [, name] of readFileSync(`${root}app/Http/Controllers/SpaceSettingsController.php`, 'utf8').matchAll(/'icon' => '(fa-[a-z0-9-]+)'/g)) names.add(name);
    for (const [, name] of readFileSync(`${root}app/Services/SpaceTabs.php`, 'utf8').matchAll(/'(fa-[a-z0-9-]+)'/g)) names.add(name);

    expect(names.size).toBeGreaterThan(25);
    expect([...names].filter((name) => faGlyph(name) === 'length')).toEqual([]);
  });

  it('maps every fa-* name the plan components draw', () => {
    const names = new Set<string>();

    for (const file of planFiles) {
      for (const [, name] of readFileSync(root + file, 'utf8').matchAll(/'(?:fa[srb]? )?(fa-[a-z0-9-]+)'/g)) names.add(name);
    }

    expect(names.size).toBeGreaterThan(12);
    expect([...names].filter((name) => faGlyph(name) === 'length' && name !== 'fa-hourglass-half')).toEqual([]);
    expect(faGlyph('fas fa-hourglass-half')).toBe('length');
    expect(faGlyph('fas fa-stop')).toBe('stop');
    // The Waiting tabs: Next 7 days and No date draw two different calendars.
    expect(faGlyph('fas fa-calendar-week')).not.toBe(faGlyph('far fa-calendar'));
  });
});
