import json
import os
from pathlib import Path
import subprocess

import mlx_whisper
import numpy as np
from align import Word, match, tokenize

ROOT = Path(__file__).resolve().parent
FFMPEG = os.environ.get('CET_FFMPEG', 'ffmpeg')
MODEL = os.environ.get('CET_WHISPER_MODEL', 'mlx-community/whisper-small.en-mlx')


def main():
    for path in sorted((ROOT / 'public/data').glob('202*.json'), reverse=True):
        paper = json.loads(path.read_text())
        output = ROOT / 'work' / f"{paper['id']}.clipcheck.jsonl"
        checked = {}
        if output.exists():
            for line in output.read_text().splitlines():
                record = json.loads(line)
                checked[record['number']] = record
        for q in paper['questions']:
            prior = checked.get(q['number'], {})
            previous_clips = [(c['text'], c['published']) for c in prior.get('clips', [])]
            current_clips = [(c['text'], [c['start'], c['end']]) for c in q['clips']]
            if previous_clips == current_clips:
                continue
            begin = max(0, q['review'][0] - 2)
            end = q['review'][1] + 2
            pcm = subprocess.check_output([FFMPEG, '-v', 'error', '-ss', str(begin), '-i', str(ROOT / 'public' / paper['audio']),
                                           '-t', str(end - begin), '-ac', '1', '-ar', '16000', '-f', 's16le', '-'])
            samples = np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768
            result = mlx_whisper.transcribe(samples, path_or_hf_repo=str(MODEL), language='en',
                                           condition_on_previous_text=False, word_timestamps=True, verbose=None)
            words = [Word(item['word'], begin + float(item['start']), begin + float(item['end']), segment)
                     for segment, part in enumerate(result['segments']) for item in part.get('words', [])]
            tokens, positions = tokenize(words)
            clips = []
            for clip in q['clips']:
                lower = next((i for i, w in enumerate(words) if w.start >= clip['start'] - 5), 0)
                upper = next((i for i, w in enumerate(words) if w.start > clip['end'] + 5), len(words)) - 1
                found = match(clip['text'], tokens, positions, lower, upper) if lower <= upper else None
                row = {'text': clip['text'], 'published': [clip['start'], clip['end']]}
                if found:
                    score, first, last = found
                    row.update(score=round(score, 2), recognized=[round(words[first].start, 2), round(words[last].end, 2)],
                               heard=''.join(w.text for w in words[first:last + 1]).strip())
                clips.append(row)
            record = {'number': q['number'], 'clips': clips}
            with output.open('a', encoding='utf-8') as file:
                file.write(json.dumps(record, ensure_ascii=False) + '\n')
            flagged = [i + 1 for i, c in enumerate(clips) if c.get('score', 0) < .8 or
                       abs(c.get('recognized', c['published'])[0] - c['published'][0]) > 1.2 or
                       abs(c.get('recognized', c['published'])[1] - c['published'][1]) > 1.2]
            if flagged:
                print(paper['id'], q['number'], '需要复查', flagged, flush=True)
        print(paper['id'], '完成', flush=True)


if __name__ == '__main__':
    main()
