/**
 * Head entry: is this document one a reader is actually looking at?
 *
 * ⚠️ FIRST, AND ITS OWN ENTRY, for the reason `web/presented.ts` explains at
 * length: four files hand one-shot tokens from one page load to the next and
 * delete them as they read, and a prerendered document that runs them spends
 * those tokens on a page nobody will ever see. All four ask this module
 * first — THREE of them (`taskUndo.ts`, `chrome/flashStore.ts` and, since the
 * post-it port, `web/notePostIt/index.ts`) by importing it directly, and ONE
 * (`keep-place.js`, the last of the four still vanilla) by reading the
 * `window.TasksPresented` it publishes — so it has to have answered before
 * any of them runs.
 *
 * ⚠️ THIS USED TO SAY TWO AND TWO, and `web/presented.ts`'s own docblock had
 * already been corrected while this one had not. An importer cannot be beaten
 * by load order at all; this tag's position is what the ONE reader of the
 * global still depends on.
 *
 * Module scripts execute in document order, so being the first tag in <head>
 * is what makes "before the other four" true.
 */

import '../web/presented';
