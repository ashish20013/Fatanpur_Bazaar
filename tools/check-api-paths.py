#!/usr/bin/env python3
"""Every API path the app and the website call must exist on the server with that method (C165).

The app's notification list called an address that never existed and showed "no notifications" for months.
Run from the repo root: python3 tools/check-api-paths.py  (exit 1 when something does not match)
"""
import glob
import re
import sys

routes = []
for f in glob.glob('apps/api/src/**/*.ts', recursive=True):
    s = open(f, encoding='utf8').read()
    parts = re.split(r"@Controller\(([^)]*)\)", s)
    for i in range(1, len(parts), 2):
        bases = re.findall(r"'([^']*)'", parts[i]) or ['']
        for m in re.finditer(r"@(Get|Post|Put|Patch|Delete)\(([^)]*)\)", parts[i + 1]):
            for p in re.findall(r"'([^']*)'", m[2]) or ['']:
                for b in bases:
                    path = '/' + '/'.join(x.strip('/') for x in (b, p) if x)
                    routes.append((m[1].upper(), path, re.compile('^' + re.sub(r':\w+(\([^)]*\))?', '[^/]+', path) + '$')))

bad = 0


def check(method, raw, where):
    global bad
    p = re.sub(r"\$\{[^{}]*(\{[^{}]*\}[^{}]*)*\}", '\0', raw)
    p = p.split('${')[0].split('?')[0].rstrip('/')  # a nested template or a query string starts here
    mine = [r for r in routes if r[0] == method]
    if any(r[2].match(x.replace('\0', 'X1')) for r in mine for x in (p, p.rstrip('\0'))):
        return
    word = re.compile('^' + '[^/]+'.join(re.escape(x) for x in p.split('\0')) + '$')
    if any(word.match(r[1]) for r in mine):  # a fixed word chosen by a variable
        return
    print('NOT ON THE SERVER:', method, raw[:100], '—', where)
    bad += 1


calls = 0
VERB = {'paged': 'GET', 'upload': 'POST'}
for f in glob.glob('apps/mobile/src/**/*.ts*', recursive=True):
    s = open(f, encoding='utf8').read()
    for m in re.finditer(r"\bapi\.(get|post|put|patch|delete|paged|upload)(?:<[^(]*>)?\(\s*(['`])(/.+?)\2", s):
        calls += 1
        check(VERB.get(m[1], m[1].upper()), m[3], f"{f}:{s[:m.start()].count(chr(10)) + 1}")
for f in glob.glob('apps/web/src/**/*.ts*', recursive=True):
    s = open(f, encoding='utf8').read()
    for m in re.finditer(r"\b(?:call|api|authed|authedRaw|publicApi|safeApi|apiPaged|publicPaged)(?:<(?:[^()]|\([^()]*\))*?>)?\(\s*(['`])(/.+?)\1", s):
        calls += 1
        how = re.match(r"\s*,\s*\{[^;]*?method:\s*'(\w+)'", s[m.end():m.end() + 130], re.S)
        check(how[1] if how else 'GET', m[2], f"{f}:{s[:m.start()].count(chr(10)) + 1}")
print(f'{calls} calls checked against {len(routes)} server routes, {bad} wrong')
sys.exit(1 if bad else 0)
