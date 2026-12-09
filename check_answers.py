import html
import json
from pathlib import Path
import re

import requests
from rapidfuzz import fuzz

ROOT = Path(__file__).resolve().parent
SESSION = requests.Session()


def fetch_paper(paper_id):
    url = f'https://www.yingyuzhenti.com/cet-6/papers/{paper_id}/listening'
    response = SESSION.get(url, timeout=30)
    response.raise_for_status()
    rows = re.findall(r'<li class="qa-item" id="q(\d+)">(.*?)</li>\s*(?=<li class="qa-item"|</ol>)', response.text, flags=re.S)
    questions = []
    for number, block in rows:
        option_area = re.search(r'<ul class="qa-options">(.*?)</ul>', block, re.S)
        answer = re.search(r'<p class="qa-answer">.*?</span>\s*([A-D])', block, re.S)
        if not option_area or not answer:
            continue
        options = re.findall(r'<li><b>([A-D])\.</b>(.*?)</li>', option_area.group(1), re.S)
        options = {k: html.unescape(re.sub('<[^>]*>', '', v)).strip() for k, v in options}
        questions.append({'number': int(number), 'options': options, 'answer': answer.group(1)})
    return {'url': url, 'questions': questions}


def main():
    mappings = {'2024-12': [136,137,138], '2025-06': [139,140,141], '2025-12': [142,143,144], '2026-06': [145,146,147]}
    for period, ids in mappings.items():
        candidates = [fetch_paper(number) for number in ids]
        for path in sorted((ROOT / 'public/data').glob(period + '-*.json')):
            paper = json.loads(path.read_text())
            def similarity(candidate):
                if len(candidate['questions']) != 25:
                    return 0
                return sum(fuzz.ratio(q['options']['A'].lower(), r['options']['A'].lower()) for q, r in zip(paper['questions'], candidate['questions'])) / 25
            best = max(candidates, key=similarity)
            differences = []
            option_differences = []
            for local, other in zip(paper['questions'], best['questions']):
                for letter in 'ABCD':
                    left = local['options'][letter]
                    right = other['options'][letter]
                    if fuzz.ratio(left.lower(), right.lower()) < 95:
                        option_differences.append({'number': local['number'], 'option': letter, 'local': left, 'external': right})
                if local['answer'] != other['answer']:
                    differences.append({'number': local['number'], 'local': local['answer'], 'external': other['answer']})
            report = {'paper': paper['id'], 'source': best['url'], 'optionSimilarity': round(similarity(best), 2), 'sourceCount': len(best['questions']), 'differences': differences, 'optionDifferences': option_differences}
            (ROOT / 'work' / f"{paper['id']}.answer-check.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
            print(json.dumps(report, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
