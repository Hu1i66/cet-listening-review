"""导出公网四级版使用的原创讲解、答案和录音定位数据。"""

import argparse
from hashlib import sha256
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LETTERS = 'ABCD'


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def condensed(data):
    return json.dumps(data, ensure_ascii=False, separators=(',', ':'))


def digest(data):
    return sha256(condensed(data).encode('utf-8')).hexdigest()


def write(path, data):
    path.write_text(condensed(data) + '\n', encoding='utf-8')


def online_paper(paper, audio):
    identifier = paper['id']
    editorial = read(ROOT / 'work' / f'{identifier}.editorial.json')
    wrong_path = ROOT / 'work' / f'{identifier}.wrong-editorial.json'
    wrong = read(wrong_path) if wrong_path.exists() else {}
    questions = []
    question_signatures = []
    for question in paper['questions']:
        number = question['number']
        entry = editorial[str(number)]
        reasons = {**wrong.get(str(number), {}), **entry['reasons']}
        if set(reasons) != set(LETTERS) or not all(reasons.values()):
            raise ValueError(f'{identifier} 第 {number} 题缺少自写选项解析')
        questions.append({
            'number': number,
            'answer': question['answer'],
            'review': question['review'],
            'reviewNotes': {
                'listen': entry['listen'],
                'reasons': reasons,
                'steps': question['reviewNotes']['steps'],
            },
        })
        question_signatures.append([
            question['stem'], [question['options'][letter] for letter in LETTERS], question['answer'],
        ])

    transcripts = [{
        'range': group['range'],
        'signature': digest([sentence['text'] for sentence in group['sentences']]),
        'sentences': [{
            'start': sentence['start'],
            'end': sentence['end'],
            'words': [[word['start'], word['end']] for word in sentence['words']],
        } for sentence in group['sentences']],
    } for group in paper['transcripts']]
    return {
        'id': identifier,
        'title': paper['title'],
        'level': paper['level'],
        'source': paper['source'],
        'paper': paper['pdfSource'],
        'textSource': f"source/{identifier.removeprefix('cet4-')}",
        'audio': audio['source'],
        'audioSource': paper['audioSource'],
        'passagePractice': paper['passagePractice'],
        'questions': questions,
        'questionSignature': digest(question_signatures),
        'transcripts': transcripts,
        **({'audioNotice': paper['audioNotice']} if 'audioNotice' in paper else {}),
    }


def export_catalog(output):
    output = Path(output)
    source = ROOT / 'public' / 'data'
    if output.resolve() == source.resolve():
        raise ValueError('请使用独立的导出目录')
    catalog = read(source / 'index-cet4.json')
    recordings = read(ROOT / 'work' / 'cet4_audio.json')
    papers = [online_paper(read(source / f"{item['id']}.json"), recordings[item['id']]) for item in catalog]
    output.mkdir(parents=True, exist_ok=True)
    for paper in papers:
        write(output / f"{paper['id']}.json", paper)
    write(output / 'index.json', [])
    write(output / 'index-cet4.json', catalog)
    print(f'导出 {len(papers)} 套，{sum(len(paper["questions"]) for paper in papers)} 题')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output_data_directory', type=Path)
    export_catalog(parser.parse_args().output_data_directory)


if __name__ == '__main__':
    main()
