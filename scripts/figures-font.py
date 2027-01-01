"""Builds src/fonts/inlay-figures-{400,600}.woff2: the digits, + and − of Be Vietnam Pro on one width, and a ≈ made of two of its
tildes. The font has no tabular figures, so numbers in tables and timers did not line up. Run by hand when the font package
changes: pip install fonttools brotli && python3 scripts/figures-font.py  (the output is committed; SIL OFL, see src/fonts/OFL.txt)."""
import shutil
from fontTools import subset
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

PKG = 'node_modules/@fontsource/be-vietnam-pro/'
for weight, width in ((400, 650), (600, 668)):
    font = TTFont(f'{PKG}files/be-vietnam-pro-latin-{weight}-normal.woff2')
    opt = subset.Options(layout_features=[], name_IDs=[0, 13, 14], hinting=False)
    s = subset.Subsetter(opt)
    s.populate(text='0123456789+−~')
    s.subset(font)
    cmap, glyf, hmtx = font.getBestCmap(), font['glyf'], font['hmtx']
    glyphs = font.getGlyphSet()
    def place(name, moves):
        pen = TTGlyphPen(None)
        for dx, dy in moves: glyphs[name].draw(TransformPen(pen, (1, 0, 0, 1, dx, dy)))
        return pen.glyph()
    made = {}
    for ch in '0123456789+−':
        n = cmap[ord(ch)]; g = glyf[n]
        made[n] = place(n, [((width - g.xMax - g.xMin) / 2, 0)])
    tilde = cmap[ord('~')]; g = glyf[tilde]; gap = (g.yMax - g.yMin) * 0.62
    made[tilde] = place(tilde, [((width - g.xMax - g.xMin) / 2, gap), ((width - g.xMax - g.xMin) / 2, -gap)])
    for n, new in made.items():
        glyf[n] = new; new.recalcBounds(glyf); hmtx[n] = (width, new.xMin)
    for t in font['cmap'].tables:
        if 0x7E in t.cmap: t.cmap[0x2248] = t.cmap.pop(0x7E)
    font['name'].setName('Inlay Figures', 1, 3, 1, 0x409)
    font.flavor = 'woff2'
    font.save(f'src/fonts/inlay-figures-{weight}.woff2')
shutil.copy(f'{PKG}LICENSE', 'src/fonts/OFL.txt')
