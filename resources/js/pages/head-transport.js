/**
 * Head entry: the one patch layer, before anything asks for anything.
 *
 * ⚠️ IT IS AN ENTRY OF ITS OWN so that it can be loaded from <head>, ahead of
 * every other module on the page. Module scripts execute in document order, so
 * "first tag" is the whole guarantee — and this being its own entry is what
 * lets a view put it first.
 *
 * ⚠️ AND IT IS A MODULE NOW, WHICH MEANS IT IS DEFERRED. A classic <script src>
 * ran before the parser moved on; this runs after the document parses. That is
 * only safe because nothing issues a request before it: no inline <script> in
 * the tree calls fetch, XMLHttpRequest or sendBeacon — measured, not assumed —
 * and every module that does is ordered after this one. An inline script that
 * fetched would slip past the interceptor without erroring, so if one is ever
 * added, it needs the token and the outbox attached by hand.
 */

import '../transport-browser.js';
