# Draft catalogs — not offered

Machine-drafted Catalan (`ca`) and Galician (`gl`) catalogs, 2026-10-04: every
`lang/en/*.php` group plus the framework JSON, placeholders and plural bars
checked key by key against English. Nothing reads this directory
(`Locales::shipped()` globs `lang/*`), so neither language is selectable.

To ship one: a fluent reviewer corrects it, then move it to `lang/{locale}/` and
`lang/{locale}.json` and finish steps 2–3 of
[the regional language plan](../dev-docs/2026-10-04-regional-language-locales.md)
(date labels, `lang:js`, shared projections, desktop imports, native resources).

Known review points: the quick-add keyword lists (`app.quick_add_words.*`) were
translated with the English bar count, while the backticked examples in the
quick-add help stayed English; the landing page still says "three languages".
