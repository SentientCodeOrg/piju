import test from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sw = require('../../public/sw.js');

/**
 * The service worker's routing decisions.
 *
 * ⚠️ THESE ARE THE LINES A MISTAKE IN IS EXPENSIVE. A worker is the stickiest
 * thing this application installs: a wrong answer here keeps being wrong after
 * the deploy that fixed it, for every reader who has already loaded a Tasks
 * page. The decisions are pure and separated from the Cache API for exactly
 * that reason — Node has no CacheStorage, and these are what must be right.
 */

const ORIGIN = 'https://app.example.org';

// --- what the worker touches at all ---

test('a page it was written for is a page', () => {
    for (const path of [
        '', '/spaces', '/mine', '/focus',
        '/stats', '/plan', '/trash',
        // The board, with and without the name slug its address carries.
        '/spaces/14', '/spaces/14-marketing-site', '/t/912',
    ]) {
        assert.strictEqual(sw.strategyFor('GET', ORIGIN + path, ORIGIN), 'page', path);
    }
});

test('a form, a data endpoint or an attachment is not', () => {
    // Settings screens are forms: a stale one shows values that are not the
    // server's and offers a Save that cannot work. The JSON under
    // /tasks/items/ is the mirror — the drawer would open full of facts
    // nobody can act on. Attachments are somebody's uploaded documents.
    for (const path of [
        '/settings', '/workspace/teams', '/mine/settings',
        '/spaces/14/settings', '/spaces/14-marketing-site/settings',
        '/teams', '/search', '/search/results',
        '/items/9', '/items/9/access', '/spaces/14/assignable',
        // ⚠️ THE OLD ROOT ADDRESS IS NOT A PAGE ANY MORE. It answers a 301,
        // and `worthCaching()` refuses a redirect — so caching it would only
        // ever store the redirect's target under the wrong key.
        '/14',
        '/attachments/4', '/attachments/4/preview',
        '/notes/3/open', '/quick-add/boards',
    ]) {
        assert.strictEqual(sw.strategyFor('GET', ORIGIN + path, ORIGIN), '', path);
    }
});

test('assets are assets, and an attachment under /assets/ is still not', () => {
    assert.strictEqual(sw.strategyFor('GET', ORIGIN + '/assets/css/app.css?v=abc', ORIGIN), 'asset');
    assert.strictEqual(sw.strategyFor('GET', ORIGIN + '/assets/build/js/app/offline.js?v=1', ORIGIN), 'asset');
});

test('a write is never answered from a cache', () => {
    // A POST answered from a cache is a write that did not happen being
    // reported as one that did. The outbox is the only thing allowed to say
    // that, and it says it about writes it is holding.
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'post']) {
        assert.strictEqual(sw.strategyFor(method, ORIGIN + '/spaces/14', ORIGIN), '', method);
    }
});

test('another origin is somebody else s business', () => {
    assert.strictEqual(sw.strategyFor('GET', 'https://fonts.example.net/x.woff2', ORIGIN), '');
    assert.strictEqual(sw.strategyFor('GET', 'https://evil.example.com/14', ORIGIN), '');
    assert.strictEqual(sw.strategyFor('GET', 'not a url', ORIGIN), '');
});

test('a path that merely starts like a board is not one', () => {
    // Anchored patterns: /tasks/14/settings and /tasks/14/files must not be
    // answered with the board's HTML.
    assert.strictEqual(sw.strategyFor('GET', ORIGIN + '/14/files', ORIGIN), '');
    assert.strictEqual(sw.strategyFor('GET', ORIGIN + '/t/912/edit', ORIGIN), '');
    assert.strictEqual(sw.strategyFor('GET', ORIGIN + '/tasksomething', ORIGIN), '');
});

// --- how a page is keyed ---

test('a board is one entry however the reader arrived at it', () => {
    // The view a reader left a board in is a server-side preference; caching
    // per query would store the same board four times and still not know which
    // one to answer with.
    assert.strictEqual(sw.pageKeyFor(ORIGIN + '/14?view=notes'), ORIGIN + '/14');
    assert.strictEqual(sw.pageKeyFor(ORIGIN + '/14'), ORIGIN + '/14');
    assert.strictEqual(sw.pageKeyFor(ORIGIN + '/14#card-9'), ORIGIN + '/14');
});

// --- what is worth keeping ---

function response(over) {
    const headers = new Headers(Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, (over || {}).headers));

    return Object.assign({ status: 200, redirected: false, type: 'basic', headers }, over || {}, { headers });
}

test('the login page a lapsed session redirected to is never cached', () => {
    // fetch follows the 302, so the response in hand is a 200 with the login
    // form's body. Caching it would serve that as somebody's board, offline,
    // forever. `redirected` is the only thing that tells them apart.
    assert.strictEqual(sw.worthCaching(response({ redirected: true }), 'page'), false);
    assert.strictEqual(sw.worthCaching(response({ redirected: true }), 'asset'), false);
});

test('only a 200 is kept', () => {
    for (const status of [204, 302, 403, 404, 500, 503]) {
        assert.strictEqual(sw.worthCaching(response({ status }), 'page'), false, String(status));
    }
    assert.strictEqual(sw.worthCaching(response(), 'page'), true);
});

test('no-store is honoured, and no-cache is not the same word', () => {
    // The product's pages carry `Cache-Control: no-cache, private`. no-cache
    // means revalidate, not "do not store" — a worker that read them as the
    // same would cache nothing at all and the feature would silently not exist.
    assert.strictEqual(sw.worthCaching(response({ headers: { 'Cache-Control': 'no-store' } }), 'page'), false);
    assert.strictEqual(sw.worthCaching(response({ headers: { 'Cache-Control': 'no-cache, private' } }), 'page'), true);
});

test('a page cache never takes anything that is not HTML', () => {
    // A page cache holding JSON is a page cache that will one day answer a
    // navigation with it.
    assert.strictEqual(sw.worthCaching(response({ headers: { 'Content-Type': 'application/json' } }), 'page'), false);
    assert.strictEqual(sw.worthCaching(response({ headers: { 'Content-Type': 'application/json' } }), 'asset'), true);
});

test('an opaque or errored answer is not kept', () => {
    assert.strictEqual(sw.worthCaching(response({ type: 'opaque' }), 'asset'), false);
    assert.strictEqual(sw.worthCaching(response({ type: 'error' }), 'asset'), false);
    assert.strictEqual(sw.worthCaching(null, 'asset'), false);
});

// --- keeping the caches bounded ---

test('the overflow is taken off the front, which is the oldest', () => {
    // The Cache API returns keys in insertion order and a re-put moves an entry
    // to the end, which makes trimming from the front an approximate LRU.
    assert.deepStrictEqual(sw.overflow(['a', 'b', 'c', 'd'], 2), ['a', 'b']);
    assert.deepStrictEqual(sw.overflow(['a', 'b'], 2), []);
    assert.deepStrictEqual(sw.overflow([], 5), []);
});

test('every build would otherwise leave a copy behind, so the caps are real', () => {
    assert.ok(sw.MAX_ASSETS > 0 && sw.MAX_PAGES > 0);
});

// --- one admin's pages are not another's ---

test('the page cache is named after the admin who owns it', () => {
    assert.notStrictEqual(sw.pageCacheFor('11'), sw.pageCacheFor('12'));
    assert.ok(sw.pageCacheFor('11').indexOf(sw.PAGE_PREFIX) === 0);
    assert.ok(sw.pageCacheFor('').indexOf('none') !== -1, 'a worker with no admin is still named something');
});

test('activating deletes every cache that is not this admin s', () => {
    // Cached page HTML is task titles, assignees and note bodies. Signing in as
    // somebody else replaces the registration, and this is what stops the new
    // worker inheriting the last person's boards.
    const mine = sw.pageCacheFor('11');
    const assets = sw.ASSET_CACHE;
    const names = [mine, assets, sw.pageCacheFor('12'), 'sentient-tasks-assets-v0', 'some-other-app-cache'];

    assert.deepStrictEqual(
        sw.staleCaches(names, mine, assets),
        [sw.pageCacheFor('12'), 'sentient-tasks-assets-v0'],
    );
});

test('a cache belonging to something else entirely is left alone', () => {
    assert.deepStrictEqual(
        sw.staleCaches(['workbox-precache', 'laravel-echo'], sw.pageCacheFor('11'), sw.ASSET_CACHE),
        [],
    );
});
