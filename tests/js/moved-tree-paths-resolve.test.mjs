import test from 'node:test';
import assert from 'node:assert';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Every path the code names must exist.
 *
 * ⚠️ THIS EXISTS BECAUSE A COPY PLAN CANNOT SEE DEPENDENCIES. The move was
 * driven by a list of directories, and three times a dependent arrived without
 * the file it needs — `offline.js` without `offline-outbox.js`, the whole of
 * `tests/js` omitted, and `offline-view.js` without the service worker it
 * registers. Each was invisible because nothing that ran knew the file was
 * supposed to be there.
 *
 * Enumerating from the plan asks "did I copy what I listed". Enumerating from
 * the CONSUMER asks "is everything the code reaches for actually here", which
 * is the question that was going wrong.
 */

const ROOT = new URL('../..', import.meta.url).pathname;

function walk(dir, out = []) {
    for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === 'vendor' || name === '.git' || name === 'build') continue;
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full, out);
        else out.push(full);
    }
    return out;
}

const SOURCES = ['app', 'resources', 'resources/js', 'routes', 'tests/js']
    .filter((d) => existsSync(join(ROOT, d)))
    .flatMap((d) => walk(join(ROOT, d)))
    .filter((f) => /\.(php|js|mjs|blade\.php)$/.test(f));

/** Paths written as web roots — the browser resolves them against public/. */
const ASSET_REF = /['"`](\/(?:assets\/[a-z0-9/_-]+\.(?:js|css)|sw\.js))['"`]/g;

test('every asset the code loads is present in public/', () => {
    const missing = new Map();

    for (const file of SOURCES) {
        const body = readFileSync(file, 'utf8');
        for (const [, ref] of body.matchAll(ASSET_REF)) {
            if (existsSync(join(ROOT, 'public', ref))) continue;
            if (!missing.has(ref)) missing.set(ref, []);
            missing.get(ref).push(relative(ROOT, file));
        }
    }

    assert.deepStrictEqual(
        [...missing.entries()].map(([ref, users]) => `${ref}  <- ${users[0]}`),
        [],
        'a file names an asset that is not in this tree',
    );
});

test('every locale that has one translation file has them all', () => {
    const langs = join(ROOT, 'lang');
    const dirs = readdirSync(langs).filter((n) => statSync(join(langs, n)).isDirectory());
    const files = new Set(dirs.flatMap((d) => readdirSync(join(langs, d))));

    for (const dir of dirs) {
        const here = new Set(readdirSync(join(langs, dir)));
        const absent = [...files].filter((f) => !here.has(f));
        assert.deepStrictEqual(absent, [], `lang/${dir} is missing ${absent.join(', ')}`);
    }
});

test('no test reads a path that does not exist', () => {
    const broken = [];

    for (const file of SOURCES.filter((f) => f.includes('/tests/js/'))) {
        const body = readFileSync(file, 'utf8');
        for (const [, ref] of body.matchAll(/readFileSync\(\s*['"`]([a-z][a-zA-Z0-9/._-]+)['"`]/g)) {
            if (!existsSync(join(ROOT, ref))) broken.push(`${relative(ROOT, file)} reads ${ref}`);
        }
    }

    assert.deepStrictEqual(broken, [], 'a test reads a file this tree does not have');
});
