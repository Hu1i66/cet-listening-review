"""导出公网四六级版使用的原创讲解、答案和录音定位数据。"""

import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent
LETTERS = 'ABCD'
SOURCE_VERSION = '20261210-8'


def cet6_assets(paper):
    identifier = paper['id']
    year, month, variant = identifier.split('-')
    pdf = quote(f'英语六级{year}年{int(month)}月第{variant}套听力真题.pdf')
    if identifier.startswith('2026-06-'):
        track = 233 + int(variant)
        audio = f'https://media.lazynote.cn/listening/cet6/{track}/index.m3u8'
        audio_source = f'https://lazynote.cn/cet6/papers/{identifier}/part2-section-a-1'
    else:
        audio = f'https://www.eduaah.com/wp-content/uploads/2026/10/CET6{year}{month}0{variant}.mp3'
        audio_source = audio
    return {
        'paper': f'https://downloads.lazynote.cn/cet6/{identifier}/{pdf}',
        'textSource': f'source/cet6/{identifier}?v={SOURCE_VERSION}',
        'audio': audio,
        'audioSource': audio_source,
        **({'audioNotice': '末段部分答题停顿较短，保留原录音节奏。'} if identifier == '2026-06-1' else {}),
    }


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def condensed(data):
    return json.dumps(data, ensure_ascii=False, separators=(',', ':'))


def digest(data):
    return sha256(condensed(data).encode('utf-8')).hexdigest()


def write(path, data):
    path.write_text(condensed(data) + '\n', encoding='utf-8')


def online_paper(paper, recordings):
    identifier = paper['id']
    level = paper.get('level', 6)
    if level == 4:
        audio = recordings[identifier]
        assets = {
            'paper': paper['pdfSource'],
            'textSource': f"source/{identifier.removeprefix('cet4-')}?v={SOURCE_VERSION}",
            'audio': audio['source'],
            'audioSource': paper['audioSource'],
            **({'audioNotice': paper['audioNotice']} if 'audioNotice' in paper else {}),
        }
        editorial = read(ROOT / 'work' / f'{identifier}.editorial.json')
        wrong_path = ROOT / 'work' / f'{identifier}.wrong-editorial.json'
        wrong = read(wrong_path) if wrong_path.exists() else {}
    else:
        assets = cet6_assets(paper)
        editorial = read(ROOT / 'work' / 'review_notes' / f'{identifier}.json')
        wrong = {}
    questions = []
    question_signatures = []
    for question in paper['questions']:
        number = question['number']
        stem = question['stem']
        signature_stem = stem
        entry = editorial[str(number)]
        reasons = {**wrong.get(str(number), {}), **entry['reasons']}
        if set(reasons) != set(LETTERS) or not all(reasons.values()):
            raise ValueError(f'{identifier} 第 {number} 题缺少自写选项解析')
        notes = {
            'listen': entry['listen'],
            'reasons': reasons,
            'steps': question['reviewNotes']['steps'],
        }
        if question['reviewNotes'].get('choices'):
            notes['choices'] = question['reviewNotes']['choices']
        if level == 6:
            notes['choices'] = entry['choices']
            if spoken := question.get('spokenQuestion') or entry.get('spoken'):
                notes['spoken'] = spoken
        item = {
            'number': number,
            'answer': question['answer'],
            'paraphrase': question.get('paraphrase', ''),
            'review': question['review'],
            'reviewNotes': notes,
            'stem': stem,
            'options': question['options'],
        }
        if question.get('stemZh'):
            item['stemZh'] = question['stemZh']
        if identifier == '2024-12-2' and number == 7:
            # The recording was checked against the source page's misprinted question.
            item['stemCorrection'] = {'text': stem, 'meaning': '女士说哪种生意的市场庞大而且持久？'}
            original = read(ROOT / 'work' / f'{identifier}.questions.json')
            signature_stem = original['questions'][number - 1]['stem']
        questions.append(item)
        question_signatures.append([
            re.sub(r'-\s+(?=[a-z])', '-', signature_stem) if level == 6 else signature_stem,
            [question['options'][letter] for letter in LETTERS],
            question['answer'],
        ])

    transcripts = [{
        'range': group['range'],
        'signature': digest([sentence['text'] for sentence in group['sentences']]),
        'sentences': [{
            'text': sentence['text'],
            'start': sentence['start'],
            'end': sentence['end'],
            'words': [{
                'text': word['text'],
                'start': word['start'],
                'end': word['end'],
            } for word in sentence['words']],
        } for sentence in group['sentences']],
    } for group in paper['transcripts']]
    return {
        'id': identifier,
        'title': paper['title'],
        'level': level,
        'source': paper['source'],
        'textEmbedded': True,
        **assets,
        'passagePractice': paper['passagePractice'],
        'questions': questions,
        'questionSignature': digest(question_signatures),
        'transcripts': transcripts,
    }


def export_catalog(output):
    output = Path(output)
    source = ROOT / 'public' / 'data'
    if output.resolve() == source.resolve():
        raise ValueError('请使用独立的导出目录')
    recordings = read(ROOT / 'work' / 'cet4_audio.json')
    output.mkdir(parents=True, exist_ok=True)
    for level, index in ((4, 'index-cet4.json'), (6, 'index.json')):
        entries = read(source / index)
        papers = [online_paper(read(source / f"{item['id']}.json"), recordings) for item in entries]
        for paper in papers:
            write(output / f"{paper['id']}.json", paper)
        write(output / index, [{key: paper[key] for key in ('id', 'title', 'level')} for paper in papers])
        print(f'导出 CET-{level} {len(papers)} 套，{sum(len(paper["questions"]) for paper in papers)} 题')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output_data_directory', type=Path)
    export_catalog(parser.parse_args().output_data_directory)


if __name__ == '__main__':
    main()
