// Run the actual TypeScript modules in a killable process, including desktop
// constructor parameter properties. No bundling and no production entry edits.
import { createRequire, registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

// Core pins the JS TypeScript compiler; the root's native compiler has no
// transpileModule API. Resolve its declared dependency from that workspace.
const { transpileModule, ModuleKind, ScriptTarget } = createRequire(new URL('../../../packages/core/package.json', import.meta.url))('typescript');

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('@piju/core/')) {
      return next(new URL(`../../../packages/core/${specifier.slice(11)}.ts`, import.meta.url).href, context);
    }
    if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
      try { return next(`${specifier}.ts`, context); } catch { /* use normal resolution error */ }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith('.ts')) return {
      format: 'module', shortCircuit: true,
      source: transpileModule(readFileSync(new URL(url), 'utf8'), {
        compilerOptions: { module: ModuleKind.ESNext, target: ScriptTarget.ES2022 }, fileName: url,
      }).outputText,
    };
    return next(url, context);
  },
});
