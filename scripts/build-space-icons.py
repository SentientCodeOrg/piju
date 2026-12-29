#!/usr/bin/env python3
"""Draw every space icon as an SVG path, for the phone (no font loads there).

Reads the classes from app/Services/SpaceIcons.php, the codepoint of each from the
bundled Font Awesome css, the outline from fa-solid-900.woff2, and writes
packages/ui/generated/space-icons.ts. Needs `pip install fonttools brotli`.
Run: python3 scripts/build-space-icons.py   (SpaceIconsMatchTheCatalogueTest reads it back)
"""
import re
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parent.parent
php = (root / 'app/Services/SpaceIcons.php').read_text()
css = (root / 'public/assets/fontawesome/css/all.min.css').read_text()
font = TTFont(root / 'public/assets/fontawesome/webfonts/fa-solid-900.woff2')
cmap, glyphs = font.getBestCmap(), font.getGlyphSet()
ascent, height = font['hhea'].ascent, font['hhea'].ascent - font['hhea'].descent

classes = re.findall(r"=> '(fas fa-[a-z0-9-]+)'", php)
rows = []
for cls in dict.fromkeys(classes):
    name = cls.split(' ')[1]
    code = re.search(r'\.' + re.escape(name) + r'[,{][^}]*?--fa:"\\([0-9a-f]+)"', css)
    assert code, f'{name} is not in the bundled css'
    glyph = glyphs[cmap[int(code.group(1), 16)]]
    pen = SVGPathPen(glyphs, lambda v: f'{v:.1f}'.rstrip('0').rstrip('.'))
    glyph.draw(TransformPen(pen, (1, 0, 0, -1, 0, ascent)))  # font y runs up, svg's runs down
    rows.append(f'  {cls!r}: {{ viewBox: \'0 0 {glyph.width} {height}\', d: {pen.getCommands()!r} }},')

(root / 'packages/ui/generated/space-icons.ts').write_text(
    '/** Generated from app/Services/SpaceIcons.php and the bundled Font Awesome by python3 scripts/build-space-icons.py. */\n'
    'export const spaceIcons: Record<string, { viewBox: string; d: string }> = {\n' + '\n'.join(rows) + '\n};\n')
print(len(rows), 'icons')
