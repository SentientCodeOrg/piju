/**
 * `mineTimelineWindow()` — `TimelineWindow::from()`'s TypeScript twin, the
 * desktop's own chart span — against the PHP's own answers in
 * `tests/fixtures/timeline-window-cases.json` (`TimelineWindowAgreesTest.php`
 * pins that the fixture is still the PHP's).
 */
import { describe, expect, it } from 'vitest';

import { mineTimelineWindow } from '../timelineChart';
import fixture from '../../../../../../tests/fixtures/timeline-window-cases.json';

describe('mineTimelineWindow agrees with TimelineWindow::from()', () => {
  it('holds cases', () => {
    expect(fixture.cases.length).toBeGreaterThanOrEqual(10);
  });

  it.each(fixture.cases.map(one => [one.name, one] as const))('%s', (_name, one) => {
    expect(mineTimelineWindow(one.dates, one.today)).toEqual(one.expect);
  });
});
