"""Export exact paragraph matches between reading papers and their bilingual source."""
import html
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
SOURCES = ROOT.parent / 'cet6-reading-recent2years/sources/lazynote'
DEST = ROOT / 'public/dictionary/reading'
DEST.mkdir(exist_ok=True)

def plain(markup):
    return ' '.join(html.unescape(re.sub(r'<[^>]*>', '', markup)).split())

for path in sorted((ROOT / 'public/reading/data').glob('20*.json')):
    sections = json.loads(path.read_text())['sections']
    paragraphs = set(sections['A']['paragraphs'])
    paragraphs.update(p['text'] for p in sections['B']['paragraphs'])
    paragraphs.update(p['text'] for a in sections['C']['articles'] for p in a['paragraphs'])
    entries = {}
    for source in SOURCES.glob(f'{path.stem}-part3-section-*.html'):
        for block in re.split(r'id="p-\d+"[^>]*>', source.read_text())[1:]:
            pair = re.match(r'(.*?)<p class="lt-zh"[^>]*>(.*?)</p>', block, re.S)
            if pair:
                en = re.sub(r'^(?:P\d+|[A-Z]\))', '', plain(pair[1])).strip()
                zh = plain(pair[2])
                if en in paragraphs and zh:
                    entries[en] = zh
    # Sentence boundaries checked against both editions of the social-media passage.
    if path.stem == '2026-06-1':
        paragraph = next(en for en in entries if en.startswith('But the pleasure and stimulation'))
        sentences = re.split(r'(?<=\.) ', paragraph)
        translations = re.findall(r'[^。]+。', entries[paragraph])
        assert len(sentences) == len(translations) == 5
        entries.update(zip(sentences, translations))
        phrase = 'people of all ages find'
        assert phrase in sentences[0]
        entries[sentences[0].replace(phrase, f'【{phrase}】')] = '各个年龄段的人所获得的'
    (DEST / path.name).write_text(json.dumps(entries, ensure_ascii=False, separators=(',', ':')))
    print(path.stem, len(entries))
