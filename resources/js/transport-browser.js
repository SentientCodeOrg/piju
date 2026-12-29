/** Publish the CommonJS-compatible API explicitly: bundling selects its export branch. */
import transport from './transport-interceptor.js';

window.SentientTransport = transport;
transport.install(window);
