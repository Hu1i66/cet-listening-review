import html
import json
from pathlib import Path
import re
import requests

from align import Word, match, read_words, tokenize

ROOT = Path(__file__).resolve().parent


def sentences(text):
    text = re.sub(r'\b(?:M|W):\s*', '', text)
    return [s.strip() for s in re.split(r'(?<!\bDr\.)(?<!\bMr\.)(?<!\bMs\.)(?<!\bMrs\.)(?<!\bSt\.)(?<=[.!?])["”]?(?:\s+)(?=[A-Z"“])', text) if s.strip()]


def source_pieces(slug):
    path = ROOT / 'work' / f'{slug}.source.json'
    if path.exists():
        cached = json.loads(path.read_text())
        cached['pieces'] = {group: sentences(' '.join(parts)) for group, parts in cached['pieces'].items()}
        return cached
    url = f'https://english-exam.lazynote.cn/cet6/sections/listening/{slug}/'
    response = requests.get(url, timeout=30)
    response.raise_for_status()
    items = re.findall(r'<p id="p-(\d+)-(\d+)" class="lt-en"[^>]*>(.*?)</p>', response.text, re.S)
    pieces = {}
    for group, _, content in items:
        content = re.sub(r'<span\b[^>]*>.*?</span>', '', content, flags=re.S)
        content = html.unescape(re.sub('<[^>]+>', '', content))
        pieces.setdefault(group, []).extend(sentences(content))
    path.write_text(json.dumps({'url': url, 'pieces': pieces}, ensure_ascii=False, indent=2))
    return {'url': url, 'pieces': pieces}


def main():
    for path in sorted((ROOT / 'public/data').glob('202*.json')):
        paper = json.loads(path.read_text())
        source = source_pieces(paper['id'])['pieces']
        words = read_words(ROOT / 'work' / f"{paper['id']}.words.json")
        audio_tokens, audio_positions = tokenize(words)
        report = []
        for q in paper['questions']:
            first = next(a for a, b in paper['passages'] if a <= q['number'] <= b)
            text_sentences = source[str(first)]
            source_words = []
            for i, sentence in enumerate(text_sentences):
                source_words.extend(Word(word, i, i, i) for word in sentence.split())
            source_tokens, source_positions = tokenize(source_words)
            quote = q['clips'][0]['text']
            found = match(quote, source_tokens, source_positions)
            if not found or found[0] < .65:
                report.append({'number': q['number'], 'error': '原文匹配不确定'})
                continue
            sentence_index = source_words[found[1]].segment
            previous = text_sentences[max(0, sentence_index - 1)]
            lower = next((i for i, w in enumerate(words) if w.start >= q['review'][0] - 35), 0)
            upper = next((i for i, w in enumerate(words) if w.start >= q['clips'][0]['start'] + 1), len(words)) - 1
            audio_match = match(previous, audio_tokens, audio_positions, lower, upper) if lower < upper else None
            item = {'number': q['number'], 'sourceScore': round(found[0], 2), 'firstSentence': text_sentences[sentence_index], 'previous': previous,
                    'currentStart': q['review'][0], 'firstClip': q['clips'][0]['start']}
            if audio_match:
                score, start, end = audio_match
                item.update(audioScore=round(score, 2), candidateStart=round(words[start].start, 2), previousEnd=round(words[end].end, 2))
            final_quote = q['clips'][-1]['text']
            last_found = match(final_quote, source_tokens, source_positions)
            if last_found and last_found[0] >= .65:
                final_sentence = text_sentences[source_words[last_found[2]].segment]
                end_lower = next((i for i, w in enumerate(words) if w.start >= q['clips'][-1]['start'] - 2), 0)
                end_upper = next((i for i, w in enumerate(words) if w.start > q['review'][1] + 20), len(words)) - 1
                end_match = match(final_sentence, audio_tokens, audio_positions, end_lower, end_upper) if end_lower < end_upper else None
                item['lastSentence'] = final_sentence
                item['currentEnd'] = q['review'][1]
                if end_match:
                    end_score, end_start, end_stop = end_match
                    item.update(endScore=round(end_score, 2), candidateEnd=round(words[end_stop].end, 2), endStart=round(words[end_start].start, 2))
            report.append(item)
        (ROOT / 'work'  / f"{paper['id']}.boundaries.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
        suspects = [r['number'] for r in report if r.get('error') or r.get('audioScore', 0) < .8 or abs(r.get('candidateStart', r['currentStart']) - r['currentStart']) > 2]
        print(paper['id'], '需核查', suspects, flush=True)


if __name__ == '__main__':
    main()
