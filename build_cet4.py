"""把本机的四级题源、原声转写和复盘笔记组装成网页数据。"""

import json
from pathlib import Path
import re

from align import TOKEN, Word, match, read_words, tokenize
from build_transcripts import build_paper

ROOT = Path(__file__).resolve().parent
WORK = ROOT / 'work'
PUBLIC = ROOT / 'public' / 'data'
LETTERS = 'ABCD'


def read(path):
    return json.loads(path.read_text())


def write(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def evidence_lines(quotes, sentences):
    tokens, positions = tokenize([Word(sentence['text'], 0, 0, index)
                                  for index, sentence in enumerate(sentences)])
    excerpts = [excerpt for quote in quotes for excerpt in re.split(r'\s*\.{3,}\s*|\s*…+\s*', quote)]
    substantive = [excerpt for excerpt in excerpts if len(TOKEN.findall(excerpt.casefold())) > 1]
    selected = set()
    for excerpt in substantive or excerpts:
        result = match(excerpt, tokens, positions)
        if result and result[0] >= .58:
            _, first, last = result
            selected.update(range(first, last + 1))
    return sorted(selected)


def match_broadcast(stem, words, begin, end):
    sample = [word for word in words if begin <= word.start < end]
    tokens, positions = tokenize(sample)
    result = match(stem, tokens, positions)
    if result and result[0] >= .61:
        _, first, last = result
        return sample[first].start, sample[last].end
    return None


def opening_heading(words):
    for index, word in enumerate(words[:250]):
        sample = ''.join(item.text for item in words[index:index + 3]).strip()
        if re.fullmatch(r'news reports?\s+(?:one|1)[.!]?', sample, re.I):
            return word.start, words[index + 3].start
    return None


def practice_windows(paper, words, audio, first_heading):
    pauses = audio['pauses']
    if len(pauses) != len(paper['questions']):
        raise ValueError(f'{paper["id"]} 的答题停顿与题数不一致')
    windows = []
    broadcasts = []
    for group in paper['transcripts']:
        first, last = group['range']
        sentences = group['sentences']
        body_start = sentences[0]['start']
        start = first_heading if first == 1 else pauses[first - 2]['end']
        end = pauses[last - 1]['end']
        if not 0 <= start <= body_start + .1 <= sentences[-1]['end'] < end <= audio['duration'] + .02:
            raise ValueError(f'{paper["id"]} 第 {first}–{last} 题录音和正文边界不一致')
        windows.append({'range': group['range'], 'start': round(max(0, start), 3), 'end': round(end, 3)})
        for number in range(first, last + 1):
            begin = sentences[-1]['end'] - .25 if number == first else pauses[number - 2]['end'] - .25
            if not match_broadcast(paper['questions'][number - 1]['stem'], words, begin, pauses[number - 1]['start'] + .3):
                broadcasts.append(number)
    return windows, broadcasts


def build(path, audio):
    paper = read(path)
    slug = paper['id']
    notes_path = WORK / f'{slug}.editorial.json'
    editorial = read(notes_path) if notes_path.exists() else {}
    wrong_path = WORK / f'{slug}.wrong-editorial.json'
    wrong_editorial = read(wrong_path) if wrong_path.exists() else {}
    words = read_words(WORK / f'{slug}.words.json')
    opening_path = WORK / f'{slug}.opening.json'
    if opening_path.exists():
        opening = read_words(opening_path)
        words = ([word for word in words if word.start < opening[0].start] + opening
                 + [word for word in words if word.start >= opening[-1].end])
    heading = opening_heading(words)
    first_heading, first_body = heading or (0, 0)
    paper['audio'] = audio['audio']
    paper['level'] = 4
    paper['audioSource'] = audio.get('sourcePage') or audio['source']
    if audio.get('notice'):
        paper['audioNotice'] = audio['notice']
    pauses = audio['pauses']
    word_windows = [(pauses[first - 2]['end'] if first > 1 else first_body, pauses[first - 1]['start'])
                    for first, _ in paper['passages']]
    paper['transcripts'] = build_paper(paper, word_windows, words)
    paper['passagePractice'], unmatched = practice_windows(paper, words, audio, first_heading)
    missing = []
    for group in paper['transcripts']:
        first, last = group['range']
        sentences = group['sentences']
        for question in paper['questions'][first - 1:last]:
            number = question['number']
            answer = question['answer']
            entry = editorial.get(str(number), {})
            wrong_reasons = wrong_editorial.get(str(number), {})
            analysis = question['optionAnalysis']
            translations = analysis['translations']
            if set(translations) != set(LETTERS) or set(analysis['incorrect']) != set(LETTERS) - {answer}:
                raise ValueError(f'{slug} 第 {number} 题的选项资料不全')
            correct = entry.get('reasons', {}).get(answer) or question['explanation']
            reasons = {letter: (entry.get('reasons', {}).get(letter) or wrong_reasons.get(letter) or
                                (correct if letter == answer else analysis['incorrect'][letter]['reason']))
                       for letter in LETTERS}
            for letter, item in analysis['incorrect'].items():
                item['reason'] = reasons[letter]
            lines = evidence_lines(entry.get('evidence') or question['evidence'], sentences)
            if lines:
                question['review'] = [round(max(0, sentences[max(0, lines[0] - 1)]['start'] - .07), 3),
                                      round(min(audio['duration'], sentences[lines[-1]]['end'] + .1), 3)]
            else:
                missing.append(number)
            steps = [{'line': line, 'stage': 'mark'} for line in lines]
            if steps:
                steps[-1].update(stage='decide', text=correct)
            review = {'choices': translations, 'listen': entry.get('listen', ''),
                      'steps': steps, 'reasons': reasons}
            if question.get('stemZh'):
                review['stemZh'] = question['stemZh']
            question['reviewNotes'] = review
    print(f'{slug} · {len(paper["questions"])} 题 · {len(editorial)} 题自写讲解'
          f' · 依据待核对 {missing} · 播报待核对 {unmatched}', flush=True)
    return paper


def main():
    audio = read(WORK / 'cet4_audio.json')
    catalog = []
    for path in sorted(WORK.glob('cet4-*.questions.json'), reverse=True):
        slug = path.name.removesuffix('.questions.json')
        paper = build(path, audio[slug])
        write(PUBLIC / f'{slug}.json', paper)
        catalog.append({key: paper[key] for key in ('id', 'title', 'level')})
    if catalog:
        write(PUBLIC / 'index-cet4.json', catalog)


if __name__ == '__main__':
    main()
