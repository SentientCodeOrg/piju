/**
 * Where work that could not leave the machine is kept — one port, three floors.
 *
 * offline-outbox.js keeps its queue in localStorage and says so in its own
 * header as a TRADE rather than a preference: a synchronous store this
 * repository can unit-test on plain Node with no DOM and no dependencies, paid
 * for with everything below. That trade is about to stop paying, for three
 * reasons none of which is going to be argued away:
 *
 *   1. **A body has to be able to be a Blob.** The outbox refuses a non-string
 *      body outright today (`refuseBody()` → `not-a-string`), which is honest,
 *      and which means a queued attachment upload cannot exist at all.
 *      localStorage has one currency and it is the string: a Blob put through
 *      it arrives as the twelve characters `[object Blob]`, and nothing
 *      anywhere says the file is gone.
 *   2. **The cross-tab lease is a LEASE and not a lock**, precisely because
 *      `getItem` and `setItem` are two independent operations with a gap
 *      between them that another tab — another PROCESS, on some browsers — may
 *      write into. The outbox documents that gap and bounds it with the
 *      server's own guards. What it cannot do is close it.
 *   3. **~5MB per origin, shared with everything else on the page**, and a
 *      write over quota THROWS. The queue already declines at 2MB to leave room
 *      for its neighbours. A mirror of a reader's tasks does not fit beside it,
 *      and must never compete with the queue for the same 5MB: the queue holds
 *      work that exists nowhere else, and the mirror holds a copy of work the
 *      server already has.
 *
 * So: a port. Four methods, every one of them promise-returning, over three
 * implementations that differ in exactly the ways above.
 *
 *   get(key)            → Promise<value|null>
 *   set(key, value)     → Promise<void>
 *   remove(key)         → Promise<void>
 *   update(key, mutate) → Promise<value>   read, mutate(current), write, resolve
 *
 * plus, on every implementation, a readable `name`, a readable `atomic`, a
 * readable `durable`, and an `available()` probe.
 *
 *                     memory()          local()           indexed()
 *   values            anything, held    strings only      anything the
 *                     BY REFERENCE                        structured clone
 *                                                         algorithm takes —
 *                                                         Blob, ArrayBuffer
 *   survives the tab  no                yes               yes
 *   update() safe
 *     across tabs     n/a — there       NO                YES, one readwrite
 *                     are none                            transaction
 *   `atomic`          false             false             true
 *   `durable`         false             true              true
 *   covered by the
 *     Node suite      yes               yes               NO — real browser
 *
 * ⚠️ `update()` IS THE WHOLE REASON THIS PORT EXISTS, AND ITS GUARANTEE IS NOT
 * THE SAME ON EVERY FLOOR. On IndexedDB the read, the mutate and the write
 * happen inside ONE `readwrite` transaction, which is a real transaction: two
 * tabs cannot interleave, and the second one's read sees the first one's write
 * or waits for it. On localStorage no such thing is available — `getItem` and
 * `setItem` are two calls, and a second document may write between them. Both
 * synchronous floors do their read-modify-write inside a single turn of the
 * event loop, which closes the gap for two callers in the SAME document and
 * does exactly nothing for two documents. `atomic` is how a caller asks which
 * of the two it has, and therefore whether it still needs the outbox's lease.
 * A caller that reads `atomic` and finds `false` has not been let down; it has
 * been told the truth early enough to keep its backstop.
 *
 * ⚠️ AND `durable` IS THE OTHER HALF OF THAT HONESTY. best() falls all the way
 * back to memory(), because a caller with no store at all is the branch nobody
 * wrote. But a queue in memory dies with the tab, and the outbox's entire job
 * is telling somebody their work is safe. A caller that cannot survive being
 * wrong about that must read `durable` before it says so.
 *
 * ⚠️ NULL IS ABSENCE, NOT A VALUE. `get()` answers `null` for a key that was
 * never written, so a store that also let `null` be WRITTEN would carry two
 * states it can never tell apart afterwards. `set(key, null)` and an `update()`
 * whose mutate returns `null` therefore both REMOVE the key. That is not a
 * shortcut taken to save a branch: it is the only reading under which
 * `set(k, v)` then `get(k)` round-trips for every value the port accepts.
 *
 * ⚠️ THE PORT STORES VALUES AND NEVER PARSES THEM. No JSON goes on or comes off
 * on the way through. A port that encoded for you would have to pick one
 * encoding, and the only one localStorage accepts is the one that destroys the
 * Blob this file exists to carry. So the caller serialises, and knows which
 * floor it is standing on — which is what `name` and `atomic` are for.
 *
 * ⚠️ `mutate` MUST BE SYNCHRONOUS, AND THE REASON IS NOT STYLE. An IndexedDB
 * transaction goes INACTIVE the moment control returns to the event loop, so a
 * mutate that awaits anything hands back a transaction that can no longer be
 * written to — `TransactionInactiveError`, from inside a promise nobody is
 * watching. Rather than let that be discovered in a browser months later, every
 * floor REFUSES a mutate that returns a thenable, including the two floors that
 * could technically have coped. The Node suite runs against those two, and a
 * guard that only fires on the untested floor is not a guard.
 *
 * ⚠️ MIGRATION COPIES FIRST AND DELETES SECOND, AND THAT ORDER IS THE WHOLE
 * POINT. `migrate(from, to, keys)` writes every key into the destination and
 * only then removes it from the source. A crash in the window between the two
 * leaves the entry in BOTH stores — a duplicate, which the outbox's idempotency
 * keys already survive by construction. The other order leaves it in NEITHER,
 * which nothing survives. It is safe to run repeatedly, it does nothing at all
 * when the source is empty, and it never overwrites a key the destination
 * already holds: that value is the newer one by definition, and only the caller
 * can know whether the older copy is worth anything.
 *
 * ⚠️ EVERY FLOOR DEGRADES AND NONE OF THEM THROWS AT THE CALLER. Safari in
 * private mode hands out a localStorage whose `setItem` throws; some browsers
 * throw on the PROPERTY, before any call; Firefox in private browsing has
 * refused to open an IndexedDB; a database can be deleted underneath a live
 * connection from another tab or from devtools; a quota refusal aborts a
 * transaction after its writes appeared to succeed. Every one of those comes
 * back as a REJECTED PROMISE. None of them comes back as an exception thrown
 * synchronously out of a getter, because a caller that has to wrap every call
 * in try/catch AND .catch() will get one of the two wrong.
 *
 * ⚠️ THE INDEXEDDB FLOOR IS NOT COVERED BY THE NODE SUITE AND CANNOT BE. Node
 * has no IndexedDB, this repository's JS tests take no packages at all, and
 * `fake-indexeddb` is a dependency this file will not introduce — that is
 * exactly why memory() exists. What the suite DOES pin about indexed() is that
 * it degrades: with no IndexedDB present every method rejects rather than
 * throwing. Its transactional behaviour is verified in a real browser, not
 * here.
 *
 * The whole file is pure and exports through module.exports for the Node tests;
 * nothing here touches the DOM, and nothing here installs itself.
 */
(function (global) {
    'use strict';

    var DB_NAME = 'sentient-offline';
    var STORE_NAME = 'kv';
    var DB_VERSION = 1;

    var PROBE_KEY = 'sentient.store.probe';

    // ⚠️ A PROBE THAT NEVER SETTLES IS WORSE THAN ONE THAT FAILS. `open()` can
    // in principle sit on `onblocked` while another tab holds an older version
    // of the database, and best() runs on the page-load path. Three seconds
    // then memory, rather than a page that never decides.
    var PROBE_TIMEOUT_MS = 3000;

    var NO_STORAGE = 'offline-store: no storage';
    var NO_INDEXEDDB = 'offline-store: no IndexedDB';
    var NOT_A_STRING = 'offline-store: localStorage takes strings only';
    var ASYNC_MUTATE = 'offline-store: update() mutate must be synchronous';
    var NO_STORE = 'offline-store: the object store is missing';
    var ABORTED = 'offline-store: the transaction aborted';

    // --- shared ---

    /**
     * Did a mutate hand back something that is still running?
     *
     * ⚠️ REFUSED ON EVERY FLOOR, INCLUDING THE ONES THAT COULD COPE. An
     * IndexedDB transaction is inactive by the time an awaited value arrives,
     * so an async mutate is a silent write failure there — and the two floors
     * the Node suite exercises would have swallowed it happily. A guard that
     * only fires where no test can see it is not a guard.
     *
     * @param {*} value Whatever mutate returned.
     * @returns {boolean}
     */
    function looksAsync(value) {
        return !!value && (typeof value === 'object' || typeof value === 'function')
            && typeof value.then === 'function';
    }

    /**
     * A rejected promise carrying one of this file's messages.
     *
     * @param {string} message
     * @returns {Promise}
     */
    function refuse(message) {
        return Promise.reject(new Error(message));
    }

    /**
     * Nothing, for a `.then` that exists only to swallow.
     *
     * @returns {void}
     */
    function noop() {}

    // --- floor 1: memory ---

    /**
     * A store that is a plain object, for tests and for the last resort.
     *
     * ⚠️ IT HOLDS THE REFERENCE, NOT A COPY, which is the one way it is
     * STRONGER than the floors that ship. A caller that mutates a value it
     * stored sees the change back through get(); on localStorage it would see
     * the string it wrote, and on IndexedDB the structured clone taken at write
     * time. A test that leans on that difference is testing this function
     * rather than the code under it.
     *
     * ⚠️ AND IT REPORTS `atomic: false` EVEN THOUGH NOTHING CAN INTERLEAVE WITH
     * IT. There are no other tabs holding a JavaScript object, so its
     * read-modify-write has no gap in practice. Reporting `true` would let a
     * test prove a guarantee against the one backend that never ships, and the
     * lease the caller then dropped would be missing in the browser.
     *
     * @returns {object} the port
     */
    function memory() {
        var cells = Object.create(null);

        /**
         * Is anything filed under this key?
         *
         * @param {string} id
         * @returns {boolean}
         */
        function has(id) {
            return Object.prototype.hasOwnProperty.call(cells, id);
        }

        /**
         * Write, or remove where the value is absence.
         *
         * @param {string} id
         * @param {*} value
         * @returns {*} what is now stored, or null
         */
        function put(id, value) {
            if (value === null || value === undefined) {
                delete cells[id];

                return null;
            }

            cells[id] = value;

            return value;
        }

        return {
            name: 'memory',
            atomic: false,
            durable: false,

            /**
             * A store made of an object is always there.
             *
             * @returns {Promise<boolean>}
             */
            available: function () {
                return Promise.resolve(true);
            },

            /**
             * @param {string} key
             * @returns {Promise<*>} null when the key was never written
             */
            get: function (key) {
                var id = String(key);

                return Promise.resolve(has(id) ? cells[id] : null);
            },

            /**
             * @param {string} key
             * @param {*} value null or undefined removes the key.
             * @returns {Promise<void>}
             */
            set: function (key, value) {
                put(String(key), value);

                return Promise.resolve();
            },

            /**
             * @param {string} key
             * @returns {Promise<void>}
             */
            remove: function (key) {
                delete cells[String(key)];

                return Promise.resolve();
            },

            /**
             * Read, mutate, write — inside one turn, which is all a single
             * document ever needed.
             *
             * @param {string} key
             * @param {Function} mutate Synchronous. Given the current value or null.
             * @returns {Promise<*>} what was written, or null where it was removed
             */
            update: function (key, mutate) {
                var id = String(key);
                var next;

                try {
                    next = mutate(has(id) ? cells[id] : null);
                } catch (e) {
                    return Promise.reject(e);
                }

                if (looksAsync(next)) {
                    return refuse(ASYNC_MUTATE);
                }

                return Promise.resolve(put(id, next));
            }
        };
    }

    // --- floor 2: localStorage ---

    /**
     * A store over localStorage — what the outbox uses today.
     *
     * ⚠️ THE STORAGE IS RESOLVED BEHIND A try/catch AND NEVER AT CALL TIME. A
     * browser with site data blocked throws on the `localStorage` PROPERTY, not
     * on the method, so `g.localStorage` on its own is an exception thrown out
     * of what looks like a field read. Building this store must be safe on any
     * browser at all; whether it WORKS is what available() answers.
     *
     * ⚠️ A NON-STRING VALUE IS REFUSED RATHER THAN STRINGIFIED. `setItem`
     * coerces, so a Blob would be stored as `[object Blob]` and read back as a
     * twelve-character string that looks like data and is not. A rejected
     * promise is a caller that finds out; a silent `[object Blob]` is a caller
     * that tells somebody their file is safe.
     *
     * @param {object} [storage] Anything with getItem/setItem/removeItem. Pass
     *                           null for none; omit for this window's own.
     * @param {object} [g] The window, for the default.
     * @returns {object} the port
     */
    function local(storage, g) {
        var backing = storage;

        if (backing === undefined) {
            try {
                backing = (g || global).localStorage;
            } catch (e) {
                backing = null;
            }
        }

        /**
         * Is there something here that answers like a Storage?
         *
         * @returns {boolean}
         */
        function usable() {
            return !!backing
                && typeof backing.getItem === 'function'
                && typeof backing.setItem === 'function'
                && typeof backing.removeItem === 'function';
        }

        /**
         * Write, or remove where the value is absence.
         *
         * @param {string} id
         * @param {*} value
         * @returns {Promise<*>} what is now stored, or null
         */
        function put(id, value) {
            if (!usable()) {
                return refuse(NO_STORAGE);
            }

            if (value === null || value === undefined) {
                try {
                    backing.removeItem(id);
                } catch (e) {
                    return Promise.reject(e);
                }

                return Promise.resolve(null);
            }

            if (typeof value !== 'string') {
                return refuse(NOT_A_STRING);
            }

            try {
                backing.setItem(id, value);
            } catch (e) {
                // Over quota, or a private-mode store that accepts nothing. The
                // caller MUST be told: it is about to say the work is safe.
                return Promise.reject(e);
            }

            return Promise.resolve(value);
        }

        return {
            name: 'local',
            atomic: false,
            durable: true,

            /**
             * Touched, not just read.
             *
             * ⚠️ Safari in private mode hands out a localStorage whose setItem
             * THROWS, so a store that is merely present proves nothing. The
             * probe writes, reads back what it wrote and removes it.
             *
             * @returns {Promise<boolean>}
             */
            available: function () {
                if (!usable()) {
                    return Promise.resolve(false);
                }

                try {
                    backing.setItem(PROBE_KEY, '1');

                    var read = backing.getItem(PROBE_KEY);

                    backing.removeItem(PROBE_KEY);

                    return Promise.resolve(read === '1');
                } catch (e) {
                    return Promise.resolve(false);
                }
            },

            /**
             * @param {string} key
             * @returns {Promise<string|null>}
             */
            get: function (key) {
                if (!usable()) {
                    return refuse(NO_STORAGE);
                }

                try {
                    var value = backing.getItem(String(key));

                    return Promise.resolve(value === undefined ? null : value);
                } catch (e) {
                    return Promise.reject(e);
                }
            },

            /**
             * @param {string} key
             * @param {string} value null or undefined removes the key.
             * @returns {Promise<void>}
             */
            set: function (key, value) {
                return put(String(key), value).then(noop);
            },

            /**
             * @param {string} key
             * @returns {Promise<void>}
             */
            remove: function (key) {
                if (!usable()) {
                    return refuse(NO_STORAGE);
                }

                try {
                    backing.removeItem(String(key));
                } catch (e) {
                    return Promise.reject(e);
                }

                return Promise.resolve();
            },

            /**
             * Read, mutate, write.
             *
             * ⚠️ THE SAME GAP THE OUTBOX ALREADY HAS, AND IT IS NOT CLOSED
             * HERE. The read and the write are one turn apart at most, which
             * settles two callers in this document and says nothing about a
             * second tab: `getItem` and `setItem` are two operations and
             * another process may write between them. `atomic` is false for
             * exactly this reason, and a caller that needs more keeps its
             * lease — or moves to indexed().
             *
             * @param {string} key
             * @param {Function} mutate Synchronous. Given the current string or null.
             * @returns {Promise<string|null>} what was written
             */
            update: function (key, mutate) {
                if (!usable()) {
                    return refuse(NO_STORAGE);
                }

                var id = String(key);
                var current;
                var next;

                try {
                    current = backing.getItem(id);
                } catch (e) {
                    return Promise.reject(e);
                }

                try {
                    next = mutate(current === undefined ? null : current);
                } catch (e) {
                    return Promise.reject(e);
                }

                if (looksAsync(next)) {
                    return refuse(ASYNC_MUTATE);
                }

                return put(id, next);
            }
        };
    }

    // --- floor 3: IndexedDB ---

    /**
     * A store over IndexedDB — Blobs, room, and a real transaction.
     *
     * ⚠️ VERIFIED IN A REAL BROWSER, NOT IN THIS REPOSITORY'S SUITE. Node has
     * no IndexedDB and these tests take no packages, so what is pinned here is
     * only that this degrades: with no `indexedDB` on the global, available()
     * answers false and every method returns a rejected promise. The
     * transaction, the upgrade, the Blob round trip and the quota behaviour are
     * a browser check.
     *
     * ⚠️ THE CONNECTION IS MEMOISED AND THE MEMO IS DROPPED WHEN IT DIES.
     * `versionchange` fires when another tab (or devtools) deletes or upgrades
     * the database underneath a live connection; holding it open BLOCKS them
     * forever. So the connection closes itself and forgets itself, and the next
     * call opens a fresh one — which is also what makes "the database was
     * deleted from under us" a reopen rather than an error the reader sees.
     *
     * @param {string} [dbName]
     * @param {string} [storeName]
     * @param {object} [g] The window, for a test that wants to supply its own.
     * @returns {object} the port
     */
    function indexed(dbName, storeName, g) {
        var host = g || global;
        var name = dbName || DB_NAME;
        var table = storeName || STORE_NAME;
        var opening = null;

        /**
         * This browser's IndexedDB, or nothing.
         *
         * ⚠️ THE PROPERTY READ IS INSIDE THE try. Reading `indexedDB` can
         * itself throw where storage is blocked by policy.
         *
         * @returns {object|null}
         */
        function factory() {
            try {
                return host.indexedDB || null;
            } catch (e) {
                return null;
            }
        }

        /**
         * The open connection, opened once.
         *
         * @returns {Promise<object>} the IDBDatabase
         */
        function open() {
            if (opening) {
                return opening;
            }

            opening = new Promise(function (resolve, reject) {
                var idb = factory();
                var request;

                if (!idb) {
                    reject(new Error(NO_INDEXEDDB));

                    return;
                }

                try {
                    request = idb.open(name, DB_VERSION);
                } catch (e) {
                    reject(e);

                    return;
                }

                request.onupgradeneeded = function () {
                    var db = request.result;

                    if (!db.objectStoreNames.contains(table)) {
                        // ⚠️ NO keyPath AND NO autoIncrement. This is a
                        // key/value store and the key is the caller's own
                        // string; an in-line key would demand that every value
                        // be an object carrying it, which forbids the Blob.
                        db.createObjectStore(table);
                    }
                };

                request.onsuccess = function () {
                    var db = request.result;

                    db.onversionchange = function () {
                        db.close();
                        opening = null;
                    };

                    db.onclose = function () {
                        opening = null;
                    };

                    if (!db.objectStoreNames.contains(table)) {
                        // A database of this name and version that somebody
                        // else made. Refusing beats writing into a shape we do
                        // not own.
                        db.close();
                        opening = null;
                        reject(new Error(NO_STORE));

                        return;
                    }

                    resolve(db);
                };

                request.onerror = function () {
                    opening = null;
                    reject(request.error || new Error(NO_INDEXEDDB));
                };
            });

            // ⚠️ A FAILED OPEN MUST NOT BE MEMOISED FOR THE LIFE OF THE PAGE.
            // Private mode can be left, a quota prompt can be answered, a
            // deleted database can be recreated — and this also marks the
            // rejection handled, so a caller that only cares about available()
            // does not raise an unhandled rejection.
            opening['catch'](function () {
                opening = null;
            });

            return opening;
        }

        /**
         * Run one transaction and resolve with what it recorded.
         *
         * ⚠️ RESOLVED ON `oncomplete`, NEVER ON A REQUEST'S `onsuccess`. A
         * `put` reports success inside a transaction that may still abort —
         * quota, a versionchange, a later request failing — and a caller told
         * about a write that then vanished is the exact failure this whole
         * product exists to avoid. `oncomplete` is the only event that means
         * the bytes are there.
         *
         * @param {string} mode 'readonly' | 'readwrite'
         * @param {Function} run Given (objectStore, record, fail).
         * @returns {Promise<*>} whatever `record` was last given
         */
        function transact(mode, run) {
            return open().then(function (db) {
                return new Promise(function (resolve, reject) {
                    var tx;

                    try {
                        tx = db.transaction(table, mode);
                    } catch (e) {
                        reject(e);

                        return;
                    }

                    var answer = null;
                    var thrown = null;

                    function record(value) {
                        answer = value;
                    }

                    function fail(error) {
                        thrown = error;

                        try {
                            tx.abort();
                        } catch (e) {
                            // Already finished; nothing left to abort.
                            reject(error);
                        }
                    }

                    tx.oncomplete = function () { resolve(answer); };
                    tx.onabort = function () { reject(thrown || tx.error || new Error(ABORTED)); };
                    tx.onerror = function () { reject(thrown || tx.error || new Error(ABORTED)); };

                    try {
                        run(tx.objectStore(table), record, fail);
                    } catch (e) {
                        // A value the structured clone algorithm refuses throws
                        // right here, out of put().
                        fail(e);
                    }
                });
            });
        }

        return {
            name: 'indexed',
            atomic: true,
            durable: true,

            /**
             * @returns {Promise<boolean>}
             */
            available: function () {
                return open().then(function () {
                    return true;
                }, function () {
                    return false;
                });
            },

            /**
             * @param {string} key
             * @returns {Promise<*>} null when the key was never written
             */
            get: function (key) {
                var id = String(key);

                return transact('readonly', function (store, record) {
                    var request = store.get(id);

                    request.onsuccess = function () {
                        record(request.result === undefined ? null : request.result);
                    };
                });
            },

            /**
             * @param {string} key
             * @param {*} value Anything structured-cloneable. null removes.
             * @returns {Promise<void>}
             */
            set: function (key, value) {
                var id = String(key);

                return transact('readwrite', function (store) {
                    if (value === null || value === undefined) {
                        store['delete'](id);

                        return;
                    }

                    store.put(value, id);
                }).then(noop);
            },

            /**
             * @param {string} key
             * @returns {Promise<void>}
             */
            remove: function (key) {
                var id = String(key);

                return transact('readwrite', function (store) {
                    store['delete'](id);
                }).then(noop);
            },

            /**
             * Read, mutate and write inside ONE readwrite transaction.
             *
             * ⚠️ THIS IS THE METHOD THE PORT WAS BUILT FOR. Two tabs draining
             * one queue cannot interleave here: IndexedDB serialises
             * overlapping readwrite transactions on the same store, so the
             * second one's read happens after the first one's write rather
             * than beside it. Everything else in this file is available on
             * localStorage too.
             *
             * ⚠️ AND `mutate` RUNS INSIDE THE REQUEST'S OWN SUCCESS HANDLER,
             * which is why it may not be async. The transaction goes inactive
             * the moment control returns to the event loop, so an awaited
             * mutate hands back a store that can no longer be written to.
             *
             * @param {string} key
             * @param {Function} mutate Synchronous. Given the current value or null.
             * @returns {Promise<*>} what was written, or null where it was removed
             */
            update: function (key, mutate) {
                var id = String(key);

                return transact('readwrite', function (store, record, fail) {
                    var request = store.get(id);

                    request.onsuccess = function () {
                        var next;

                        try {
                            next = mutate(request.result === undefined ? null : request.result);
                        } catch (e) {
                            fail(e);

                            return;
                        }

                        if (looksAsync(next)) {
                            fail(new Error(ASYNC_MUTATE));

                            return;
                        }

                        try {
                            if (next === null || next === undefined) {
                                store['delete'](id);
                                record(null);

                                return;
                            }

                            store.put(next, id);
                            record(next);
                        } catch (e) {
                            fail(e);
                        }
                    };
                });
            }
        };
    }

    // --- choosing one ---

    /**
     * Settle a probe within a bound, treating "never answered" as "no".
     *
     * @param {Promise} promise
     * @param {number} ms
     * @param {object} host Anything carrying setTimeout.
     * @returns {Promise<boolean>}
     */
    function within(promise, ms, host) {
        var clock = (host && typeof host.setTimeout === 'function') ? host : null;

        if (!clock && typeof setTimeout === 'function') {
            clock = { setTimeout: setTimeout, clearTimeout: clearTimeout };
        }

        if (!clock) {
            return promise;
        }

        return new Promise(function (resolve) {
            var timer = clock.setTimeout(function () { resolve(false); }, ms);

            promise.then(function (value) {
                clock.clearTimeout(timer);
                resolve(value);
            }, function () {
                clock.clearTimeout(timer);
                resolve(false);
            });
        });
    }

    /**
     * The best store this browser will actually give us: indexed, then local,
     * then memory.
     *
     * ⚠️ THE LAST RESORT IS ALWAYS memory(), EVEN WHEN THE CALLER SUPPLIED THE
     * CANDIDATES AND EVERY ONE OF THEM FAILED. A caller holding no store at all
     * is the branch nobody writes and everybody hits once. What memory() costs
     * is stated rather than hidden: `durable` is false, and a caller about to
     * promise somebody their work is safe has to read it.
     *
     * @param {object} [options] {candidates, dbName, storeName, storage, global, probeTimeout}
     * @returns {Promise<object>} a store, always
     */
    function best(options) {
        var settings = options || {};
        var host = settings.global || global;
        var bound = settings.probeTimeout === undefined ? PROBE_TIMEOUT_MS : settings.probeTimeout;

        var candidates = settings.candidates || [
            function () { return indexed(settings.dbName, settings.storeName, host); },
            function () { return local(settings.storage, host); },
            function () { return memory(); }
        ];

        /**
         * Try candidates from here down.
         *
         * @param {number} index
         * @returns {Promise<object>}
         */
        function from(index) {
            if (index >= candidates.length) {
                return Promise.resolve(memory());
            }

            var store;

            try {
                store = candidates[index]();
            } catch (e) {
                return from(index + 1);
            }

            if (!store || typeof store.available !== 'function') {
                return from(index + 1);
            }

            var probe;

            try {
                probe = store.available();
            } catch (e) {
                // A floor that throws out of its own probe has answered.
                return from(index + 1);
            }

            return within(Promise.resolve(probe), bound, host).then(function (ok) {
                return ok ? store : from(index + 1);
            }, function () {
                return from(index + 1);
            });
        }

        return from(0);
    }

    // --- moving a store's contents to another store ---

    /**
     * Copy named keys from one store into another, then remove them from the
     * source. In that order, and never the other one.
     *
     * ⚠️ A CRASH BETWEEN THE TWO PHASES MUST DUPLICATE, NEVER LOSE. Copy-then-
     * delete leaves an interrupted run with the entry in both stores; the
     * outbox's idempotency keys mean a queue entry replayed twice is executed
     * once, so a duplicate is survivable by construction. Delete-then-copy
     * leaves it in neither, and nothing anywhere survives that.
     *
     * ⚠️ IT NEVER OVERWRITES A KEY THE DESTINATION ALREADY HOLDS. The
     * destination is where the caller has been reading and writing since the
     * move; its copy is newer by definition, and dropping a live queue on top
     * of it would replay writes that have already gone out. Such a key is
     * reported as `collided` and left in BOTH stores untouched — which means a
     * stale source key can linger, and that is the cheaper of the two wrongs.
     * Only the caller knows which copy is the real one.
     *
     * ⚠️ AND IT NEVER REJECTS. A store that refuses is a `failed` entry, not an
     * exception: the caller's next move is the same either way — carry on with
     * the store it has — and a migration that throws on the way into a page is
     * a page that does not load.
     *
     * @param {object} from The store to read and then empty.
     * @param {object} to The store to fill.
     * @param {Array<string>} keys The keys to move. Nothing else is touched.
     * @returns {Promise<object>} {copied, collided, missing, failed} — key names
     */
    function migrate(from, to, keys) {
        var report = { copied: [], collided: [], missing: [], failed: [] };
        var names = [];
        var i;

        for (i = 0; i < (keys || []).length; i++) {
            names.push(String(keys[i]));
        }

        if (!from || !to || !names.length) {
            return Promise.resolve(report);
        }

        /**
         * Phase one: every copy that can be made, is made.
         *
         * @param {number} index
         * @returns {Promise<void>}
         */
        function copy(index) {
            if (index >= names.length) {
                return Promise.resolve();
            }

            var key = names[index];

            return from.get(key).then(function (value) {
                if (value === null || value === undefined) {
                    report.missing.push(key);

                    return null;
                }

                return to.get(key).then(function (existing) {
                    if (existing !== null && existing !== undefined) {
                        report.collided.push(key);

                        return null;
                    }

                    return to.set(key, value).then(function () {
                        report.copied.push(key);
                    });
                });
            }).then(function () {
                return copy(index + 1);
            }, function () {
                // ⚠️ A KEY THAT COULD NOT BE COPIED IS NEVER REMOVED, which is
                // the whole reason the two phases are separate.
                report.failed.push(key);

                return copy(index + 1);
            });
        }

        /**
         * Phase two: and only now, the source lets go — of what landed.
         *
         * @param {number} index
         * @returns {Promise<void>}
         */
        function erase(index) {
            if (index >= report.copied.length) {
                return Promise.resolve();
            }

            // A remove that fails leaves a duplicate, which the next run
            // reports as a collision and leaves alone. Survivable; loss is not.
            return from.remove(report.copied[index]).then(noop, noop).then(function () {
                return erase(index + 1);
            });
        }

        return copy(0).then(function () {
            return erase(0);
        }).then(function () {
            return report;
        });
    }

    var api = {
        memory: memory,
        local: local,
        indexed: indexed,
        best: best,
        migrate: migrate,
        DB_NAME: DB_NAME,
        STORE_NAME: STORE_NAME,
        DB_VERSION: DB_VERSION,
        PROBE_TIMEOUT_MS: PROBE_TIMEOUT_MS
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;      // test / CommonJS context
    } else {
        global.SentientOfflineStore = api;
    }
})(typeof window !== 'undefined' ? window : this);
