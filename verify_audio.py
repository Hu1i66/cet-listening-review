import argparse
import json
import os
from pathlib import Path
import subprocess

import mlx_whisper
import numpy as np
from rapidfuzz import fuzz

ROOT = Path(__file__).resolve().parent
FFMPEG = os.environ.get('CET_FFMPEG', 'ffmpeg')
MODEL = os.environ.get('CET_WHISPER_MODEL', 'mlx-community/whisper-small.en-mlx')


def main():
    parser = argparse.ArgumentParser(description='重新转写单题回听区间，核对是否覆盖答案依据。')
    parser.add_argument('sets', nargs='*', metavar='套卷编号', help='例如 2026-06-1，省略则处理全部套卷')
    args = parser.parse_args()
    for path in sorted((ROOT / 'public/data').glob('202*.json'), reverse=True):
        paper = json.loads(path.read_text())
        if args.sets and paper['id'] not in args.sets:
            continue
        output = ROOT / 'work' / f"{paper['id']}.recheck.jsonl"
        checked = set()
        if output.exists():
            checked = {json.loads(line)['number'] for line in output.read_text().splitlines()}
        for q in paper['questions']:
            if q['number'] in checked:
                continue
            begin, end = q['review']
            begin = max(0, begin - 2)
            end += 2
            pcm = subprocess.check_output([
                FFMPEG, '-v', 'error', '-ss', str(begin), '-i', str(ROOT / 'public' / paper['audio']),
                '-t', str(end - begin), '-ac', '1', '-ar', '16000', '-f', 's16le', '-'
            ])
            samples = np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768
            result = mlx_whisper.transcribe(samples, path_or_hf_repo=str(MODEL), language='en',
                                           condition_on_previous_text=False, word_timestamps=True, verbose=None)
            segments = [{'start': round(begin + float(s['start']), 2), 'end': round(begin + float(s['end']), 2),
                         'text': s['text'].strip()} for s in result['segments'] if s['text'].strip()]
            transcript = ' '.join(s['text'] for s in segments)
            scores = [round(fuzz.partial_ratio(c['text'].lower(), transcript.lower()) / 100, 2) for c in q['clips']]
            record = {'number': q['number'], 'range': q['review'], 'scores': scores, 'segments': segments}
            with output.open('a', encoding='utf-8') as file:
                file.write(json.dumps(record, ensure_ascii=False) + '\n')
            if not scores or min(scores) < .8:
                print(paper['id'], f"第 {q['number']} 题待核对，匹配分", scores, flush=True)
        print(paper['id'], '核对完成', flush=True)


if __name__ == '__main__':
    main()
