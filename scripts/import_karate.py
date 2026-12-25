#!/usr/bin/env python3
"""Imports articles, terms and the timeline from the owner's KARATE encyclopedia into JSON the app can read offline.

Usage: python3 scripts/import_karate.py /path/to/KARATE
A maintenance tool, not part of the build: it needs Python 3 with PyYAML. The output is committed.
Only reference sections are taken. Sections that teach techniques step by step (kihon, bunkai, stances,
kumite drills) are left out on purpose: practical technique is learnt with a coach.
"""
import json, re, subprocess, sys
from pathlib import Path
import yaml

SECTIONS = ['history', 'shotokan', 'kyokushinkai', 'masters', 'kata', 'philosophy', 'belts', 'rules', 'organizations', 'comparison', 'uzbekistan', 'library']
META = ['author', 'year', 'language', 'bookType', 'title', 'titleJa', 'kana', 'romaji', 'translation', 'summary', 'style', 'aliases', 'status', 'updated', 'order',
        'kataStyle', 'movements', 'level', 'rank', 'family', 'born', 'died', 'birthplace', 'nameJa', 'founded', 'founder', 'website']
REF = re.compile(r'<Ref\s+n=(?:\{(\d+)\}|"(\d+)")\s*/>')
CALLOUT = re.compile(r'^<Callout\s+type="(\w+)"(?:\s+title="([^"]*)")?\s*>$')
LIST = re.compile(r'^(\s*)([-*]|\d+\.)\s+(.*)$')
leftovers = set()

def inline(text):
    text = REF.sub(lambda m: f'[^{m.group(1) or m.group(2)}]', text).strip()
    for tag in re.findall(r'</?[A-Za-z][^>]*>', text):
        leftovers.add(tag)
    return text

def cells(line):
    return [inline(c.replace('\\|', '|')) for c in re.split(r'(?<!\\)\|', line.strip().strip('|'))]

def blocks(lines):
    out, i = [], 0
    while i < len(lines):
        line = lines[i].rstrip()
        stripped = line.strip()
        if not stripped or stripped == '---':
            i += 1
            continue
        m = CALLOUT.match(stripped)
        if m:
            j = i + 1
            while j < len(lines) and lines[j].strip() != '</Callout>':
                j += 1
            out.append(['c', m.group(1), m.group(2) or '', blocks(lines[i + 1:j])])
            i = j + 1
            continue
        if stripped.startswith('#'):
            depth = len(stripped) - len(stripped.lstrip('#'))
            out.append(['h', min(max(depth, 2), 3), inline(stripped.lstrip('#'))])
            i += 1
            continue
        if stripped.startswith('|'):
            rows = []
            while i < len(lines) and lines[i].strip().startswith('|'):
                rows.append(lines[i])
                i += 1
            body = [cells(r) for r in rows if not re.match(r'^\s*\|?[\s:|-]+\|?\s*$', r)]
            if body:
                out.append(['t', body[0], body[1:]])
            continue
        m = LIST.match(line)
        if m:
            ordered = m.group(2)[0].isdigit()
            items = []
            while i < len(lines):
                cur = lines[i].rstrip()
                lm = LIST.match(cur)
                if lm:
                    items.append(lm.group(3))
                elif cur.strip() and cur.startswith(' ') and items:
                    items[-1] += ' ' + cur.strip()
                else:
                    break
                i += 1
            out.append(['ol' if ordered else 'ul', [inline(x) for x in items]])
            continue
        para = []
        while i < len(lines):
            cur = lines[i].strip()
            if not cur or cur == '---' or cur.startswith(('#', '|', '<Callout')) or cur == '</Callout>' or LIST.match(lines[i]):
                break
            para.append(cur)
            i += 1
        out.append(['p', inline(' '.join(para))])
    return out

def source(s):
    keep = {k: s[k] for k in ('title', 'author', 'year', 'publisher', 'url', 'accessed', 'pages', 'note') if s.get(k) not in (None, '')}
    if 'year' in keep:
        keep['year'] = str(keep['year'])
    return keep

def main(root):
    root = Path(root)
    commit = subprocess.run(['git', '-C', str(root), 'rev-parse', '--short', 'HEAD'], capture_output=True, text=True).stdout.strip()
    out = Path(__file__).resolve().parent.parent / 'src' / 'content' / 'karate'
    out.mkdir(parents=True, exist_ok=True)
    index = {'repository': 'https://github.com/Bahrom787/KARATE', 'commit': commit, 'sections': [], 'articles': []}
    for section in SECTIONS:
        bodies = {}
        for path in sorted((root / 'content' / section).glob('*.mdx')):
            raw = path.read_text(encoding='utf-8')
            _, front, body = raw.split('---', 2)
            fm = yaml.safe_load(front)
            slug = path.stem
            meta = {k: fm[k] for k in META if fm.get(k) not in (None, '', [])}
            for k in ('founded', 'updated', 'born', 'died', 'year'):
                if k in meta or (k == 'year' and False):
                    meta[k] = str(meta[k])
            if slug == '_index':
                index['sections'].append({'id': section, 'title': fm['title'], 'summary': fm.get('summary', '')})
            meta.update({'section': section, 'slug': slug})
            index['articles'].append(meta)
            bodies[slug] = {
                'body': blocks(body.split('\n')),
                'sources': [source(s) for s in fm.get('sources') or []],
                'infobox': [[str(r['label']), str(r['value'])] for r in fm.get('infobox') or []],
                'related': fm.get('related') or [],
            }
        (out / f'{section}.json').write_text(json.dumps(bodies, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    terms = []
    for path in sorted((root / 'data' / 'terminology').glob('*.json')):
        for t in json.loads(path.read_text(encoding='utf-8')):
            t['sources'] = [source(s) for s in t.get('sources') or []]
            terms.append(t)
    (out / 'terms.json').write_text(json.dumps(terms, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    timeline = json.loads((root / 'data' / 'timeline.json').read_text(encoding='utf-8'))
    for e in timeline:
        e['sources'] = [source(s) for s in e.get('sources') or []]
    (out / 'timeline.json').write_text(json.dumps(timeline, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    (out / 'index.json').write_text(json.dumps(index, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print('commit', commit, 'articles', len(index['articles']), 'terms', len(terms), 'timeline', len(timeline))
    print('leftover tags', sorted(leftovers)[:20])

if __name__ == '__main__':
    main(sys.argv[1])
