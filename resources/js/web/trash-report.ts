/**
 * The bin's tally sentence, which lives in `@piju/ui/trash-report` now so the
 * phone's bin says what the web's does.
 *
 * ⚠️ RE-EXPORTED WITH `import` + `export {}`, NEVER `export … from` —
 * `EveryViteEntryExistsTest`'s module-graph walker's edge regex is anchored
 * on `^import`.
 */

import { reportOn, type Report, type Tally } from '@piju/ui/trash-report';

export { reportOn };
export type { Report, Tally };
