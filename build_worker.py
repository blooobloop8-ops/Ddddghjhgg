#!/usr/bin/env python3
"""Rebuilds worker.js: the original worker (everything above/below the theme maker) + theme_engine.js + theme_glue.js.
usage: python3 build_worker.py worker_original.txt worker.js"""
import re, sys
src=open(sys.argv[1],encoding='utf-8').read().split('\n')
start=next(n for n,l in enumerate(src) if l.startswith('// ---- CSS theme maker'))
end=next(n for n,l in enumerate(src) if l.startswith('function withFiles'))
head='\n'.join(src[:start]); tail='\n'.join(src[end:])
eng=open('theme_engine.js').read(); eng=re.sub(r'\nexport \{[\s\S]*?\};\s*$','\n',eng)
glue=open('theme_glue.js').read()
w=head+'\n'+eng+'\n'+glue+'\n'+tail
a=w.index('{ name: "theme", description'); b=w.index('{ name: "broadcast"')
newcmd='''{ name: "theme", description: "Makes, imports or converts a .css theme for Glagglepedia, with a real preview.", ...where,
            options: [
              { type: 3, name: "type", description: "Where the CSS goes", required: true, choices: [
                { name: "Personal CSS", value: "personal" }, { name: "MediaWiki CSS", value: "mediawiki" },
                { name: "Convert MediaWiki CSS to Personal CSS", value: "convert" }] },
              { type: 11, name: "css", description: "Your existing .css file to import (kept whole, fonts included)" },
              { type: 3, name: "page", description: "Which page to preview", choices: [{ name: "Main page", value: "main" }, { name: "Character or species page", value: "character" }] },
              { type: 3, name: "mode", description: "Preview in light or dark mode", choices: [{ name: "Light", value: "light" }, { name: "Dark", value: "dark" }] },
              { type: 3, name: "theme_template", description: "Start from a theme template", choices: [{ name: "Enphosic Theme", value: "enphosic" }, { name: "Frowntown", value: "frowntown" }] }] },
          '''
w=w[:a]+newcmd+w[b:]
a=w.index('    if (i.data.name === "theme") {'); b=w.index('    if (i.data.name === "help")')
w=w[:a]+'    if (i.data.name === "theme") return themeCommand(i, env, ctx);\n'+w[b:]
open('worker.js','w').write(w); print('worker.js', len(w.split('\n')), 'lines')
