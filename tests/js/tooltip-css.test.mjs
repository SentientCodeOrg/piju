/** `resources/js/web/tooltip.css` — the `[data-tip]` bubble. Here, not in vitest, which reads a `.css` `?raw` as ''. */
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

const CSS = readFileSync("resources/js/web/tooltip.css", "utf8");

test("the bubble takes the theme's own colours, so dark mode follows the tokens", () => {
    assert.match(CSS, /\.piju-tip\s*\{[^}]*background:\s*var\(--ink\)/);
    assert.match(CSS, /\.piju-tip\s*\{[^}]*color:\s*var\(--on-accent\)/);
});
