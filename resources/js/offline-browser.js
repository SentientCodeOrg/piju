/** Browser boot order is explicit even when the bundler wraps these APIs as CommonJS. */
import './transport-browser.js';
import store from './offline-store.js';
import outbox from './offline-outbox.js';

window.SentientOfflineStore = store;
window.SentientOutbox = outbox;
outbox.install(window);
