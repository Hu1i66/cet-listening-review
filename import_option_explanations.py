import html
import json
from pathlib import Path
import re

import requests
from rapidfuzz.fuzz import ratio

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / 'work' / 'option_explanations.json'


def clean(fragment):
    return ' '.join(html.unescape(re.sub(r'<[^>]+>', '', fragment)).split())


def span(fragment, class_name):
    result = re.search(rf'<span\b[^>]*class="{class_name}"[^>]*>(.*?)</span>', fragment, re.S)
    return clean(result.group(1)) if result else ''


def main():
    result = {}
    session = requests.Session()
    for path in sorted((ROOT / 'public/data').glob('202*.json')):
        paper = json.loads(path.read_text())
        response = session.get(paper['source'], timeout=30)
        response.raise_for_status()
        chunks = re.split(r'<div id="q-(\d+)" class="lqp-unit"', response.text)
        pages = {int(number): content for number, content in zip(chunks[1::2], chunks[2::2])}
        items = {}
        for question in paper['questions']:
            number, answer = question['number'], question['answer']
            block = pages[number]
            options = dict(re.findall(r'<span data-pdh-letter="([ABCD])"[^>]*>(.*?)</span>', block, re.S))
            for letter, text in options.items():
                if ratio(clean(text).casefold(), question['options'][letter].casefold()) < 80:
                    raise ValueError(f'{paper["id"]} #{number} {letter}: option mismatch')
            choices = re.search(r'<ul class="lqp-trans-choices"[^>]*>(.*?)</ul>', block, re.S)
            if not choices:
                raise ValueError(f'{paper["id"]} #{number}: missing translations')
            translations = {}
            for item in re.findall(r'<li\b[^>]*>(.*?)</li>', choices.group(1), re.S):
                letter = span(item, 'lqp-trans-letter').rstrip(')')
                text = re.sub(r'<span\b[^>]*class="lqp-trans-letter"[^>]*>.*?</span>', '', item, flags=re.S)
                translations[letter] = clean(text)
            verdicts = {}
            for item in re.findall(r'<li class="rp-verdict is-bad"[^>]*>(.*?)</li>', block, re.S):
                letter = span(item, 'rp-verdict-letter').rstrip(')')
                verdicts[letter] = {
                    'type': span(item, 'rp-flag rp-flag--bad'),
                    'reason': span(item, 'rp-verdict-reason'),
                }
            if set(translations) != set('ABCD') or set(verdicts) != set('ABCD') - {answer}:
                raise ValueError(f'{paper["id"]} #{number}: incomplete option analysis')
            if any(not entry['reason'] for entry in verdicts.values()):
                raise ValueError(f'{paper["id"]} #{number}: empty explanation')
            items[str(number)] = {'translations': translations, 'incorrect': verdicts}
        result[paper['id']] = items
        print(paper['id'], len(items), '题', flush=True)
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
