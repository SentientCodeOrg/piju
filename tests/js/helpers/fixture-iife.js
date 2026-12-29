/**
 * A browser IIFE the size of the contract, for tests/js/dom-harness.test.mjs.
 *
 * It exists so `evaluate()` can be tested against something whose behaviour is
 * obvious, rather than against a real file whose failure would read as a bug
 * in the file under test. It is not shipped and nothing includes it.
 */
(function (window, document) {
    'use strict';

    window.HarnessFixture = {
        now: Date.now(),
        sawDocument: !!document
    };
}(window, document));
