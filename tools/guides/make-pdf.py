"""docs/guides/*.md -> one A5 PDF per guide (A5 reads well on a phone and prints two to a sheet).
Usage: python3 tools/guides/make-pdf.py OUT_DIR   (needs python "markdown" and node "playwright")"""
import base64, pathlib, re, subprocess, sys
import markdown

root = pathlib.Path(__file__).resolve().parents[2]
out = pathlib.Path(sys.argv[1]).resolve()
out.mkdir(parents=True, exist_ok=True)
fonts = "".join(
    f"@font-face{{font-family:M;font-weight:{w};src:url(data:font/woff2;base64,{base64.b64encode(f.read_bytes()).decode()});unicode-range:{r}}}"
    for w in (400, 600)
    for s, r in (("deva", "U+0900-097F,U+20B9,U+200C-200D"), ("latin", "U+0000-00FF,U+2013-2026"))
    for f in [next((root / "apps/web").glob(f"[!.n]*/**/mukta-{s}-{w}*.woff2"))]
)
css = fonts + """
body{font:11pt/1.55 M,sans-serif;color:#23302a;margin:0}
h1{font-size:20pt;line-height:1.25;color:#166b3c;margin:0 0 8pt;border-bottom:2pt solid #166b3c;padding-bottom:6pt}
h2{font-size:14pt;color:#166b3c;margin:16pt 0 4pt;break-after:avoid}
p,ul,ol{margin:5pt 0} li{margin:3pt 0} ol,ul{padding-left:18pt}
table{break-inside:avoid;border-collapse:collapse;width:100%;margin:6pt 0} th,td{border:.6pt solid #cfd6cf;padding:4pt 6pt;text-align:left;vertical-align:top}
th{background:#eef5ef} tr{break-inside:avoid}
img{display:block;height:80mm;margin:6pt auto;border:.6pt solid #cfd6cf;border-radius:6pt}
code{font-family:M,monospace;background:#f1f1ec;padding:0 3pt}
"""
for f in sorted((root / "docs/guides").glob("0*.md")):
    html = markdown.markdown(f.read_text(), extensions=["tables", "sane_lists"])
    html = re.sub(r'src="img/([^"]+)"', lambda m: 'src="data:image/webp;base64,' + base64.b64encode((f.parent / "img" / m[1]).read_bytes()).decode() + '"', html)
    page = out / f"{f.stem}.html"
    page.write_text(f'<!doctype html><html lang="hi"><meta charset="utf-8"><title>{f.stem}</title><style>{css}</style><body>{html}')
subprocess.run(["node", "-e", """
const { chromium } = require('playwright'); const fs = require('fs'); const d = process.argv[1];
(async () => { const b = await chromium.launch(); const p = await b.newPage();
for (const f of fs.readdirSync(d).filter((x) => x.endsWith('.html'))) { await p.goto('file://' + d + '/' + f); await p.evaluate(() => document.fonts.ready);
await p.pdf({ path: d + '/' + f.replace('.html', '.pdf'), format: 'A5', printBackground: true, margin: { top: '12mm', bottom: '14mm', left: '11mm', right: '11mm' }, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="font-size:7pt;width:100%;text-align:center;color:#777">Fatanpur Bazaar &middot; <span class="pageNumber"></span>/<span class="totalPages"></span></div>' }); fs.unlinkSync(d + '/' + f); }
await b.close(); })();""", str(out)], check=True, cwd=root)
