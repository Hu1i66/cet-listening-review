import json
from difflib import SequenceMatcher
from pathlib import Path
import re

from align import TOKEN, normalize, read_words, tokenize

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / 'work' / 'transcripts.json'
WORD_SPAN = re.compile(r"[A-Za-z0-9]+(?:['’][A-Za-z]+)?")


def sentence_tokens(text):
    return TOKEN.findall(normalize(text))


def interpolate_times(sentences, words):
    for index, sentence in enumerate(sentences):
        if sentence['matches']:
            sentence['start'] = words[sentence['matches'][0]].start
            sentence['end'] = words[sentence['matches'][-1]].end
            continue
        previous = next((item for item in reversed(sentences[:index]) if item['matches']), None)
        following = next((item for item in sentences[index + 1:] if item['matches']), None)
        duration = max(.35, min(4.5, sentence['length'] * .38))
        if previous and following:
            left = words[previous['matches'][-1]].end
            right = words[following['matches'][0]].start
            sentence['start'] = left + max(0, (right - left) * .42)
            sentence['end'] = min(right, sentence['start'] + duration)
        elif previous:
            sentence['start'] = words[previous['matches'][-1]].end
            sentence['end'] = sentence['start'] + duration
        elif following:
            end = words[following['matches'][0]].start
            sentence['start'] = max(0, end - duration)
            sentence['end'] = end
        else:
            sentence['start'] = sentence['end'] = 0
    for index in range(1, len(sentences)):
        previous, current = sentences[index - 1], sentences[index]
        current['start'] = max(current['start'], previous['start'] + .05)
        current['end'] = max(current['end'], current['start'] + .08)


def apply_clip_anchors(rows, paper, first, last):
    clips = [
        clip
        for question in paper['questions']
        if first <= question['number'] <= last
        for clip in question.get('clips', [])
    ]
    for row in rows:
        sentence = sentence_tokens(re.sub(r'^[MW]:\s*', '', row['text']))
        for clip in clips:
            if sentence_tokens(re.sub(r'^[MW]:\s*', '', clip['text'])) == sentence:
                row.update(start=clip['start'], end=clip['end'], matches=[0], anchored=True)
                break


def apply_word_times(row, words):
    displays = WORD_SPAN.findall(row['text'])
    mapped = row.get('wordMappings', [])
    if len(displays) != len(mapped):
        raise ValueError(f"词级时间戳与原句不匹配：{row['text']!r}")
    times = [None] * len(displays)
    if row.get('anchored'):
        weights = [max(1, len(word)) for word in displays]
        total_weight = sum(weights)
        cursor = row['start']
        for index, weight in enumerate(weights):
            duration = (row['end'] - row['start']) * weight / total_weight
            times[index] = (cursor, cursor + duration)
            cursor += duration
    else:
        known = []
        for index, word_index in enumerate(mapped):
            if word_index is None:
                continue
            times[index] = (words[word_index].start, words[word_index].end)
            known.append(index)
        unknown_runs = []
        cursor = 0
        for index in known + [len(displays)]:
            if cursor < index:
                unknown_runs.append((cursor, index))
            cursor = index + 1
        for start_index, end_index in unknown_runs:
            left_end = times[start_index - 1][1] if start_index else row['start']
            right_start = times[end_index][0] if end_index < len(times) else row['end']
            weights = [max(1, len(displays[i])) for i in range(start_index, end_index)]
            total_weight = sum(weights)
            cursor = left_end
            gap = max(0, right_start - left_end)
            for index, weight in zip(range(start_index, end_index), weights):
                duration = gap * weight / total_weight
                times[index] = (cursor, cursor + duration)
                cursor += duration
        for index in range(1, len(times)):
            start = max(times[index][0], times[index - 1][1])
            times[index] = (start, max(start + .05, times[index][1]))
    minimum = min(.05, (row['end'] - row['start']) / max(1, len(times)))
    cursor = row['start']
    for index, (start, end) in enumerate(times):
        # Reserve time for the remaining words when several timestamps cluster at the end.
        latest_end = row['end'] - minimum * (len(times) - index - 1)
        start = min(latest_end - minimum, max(cursor, start))
        end = min(latest_end, max(start + minimum, end))
        times[index] = (start, end)
        cursor = end
    row['words'] = [
        {'text': text, 'start': round(start, 3), 'end': round(end, 3)}
        for text, (start, end) in zip(displays, times)
    ]


def build_paper(paper, word_windows=None, audio_words=None):
    source = json.loads((ROOT / 'work' / f"{paper['id']}.source.json").read_text())['pieces']
    words = audio_words if audio_words is not None else read_words(ROOT / 'work' / f"{paper['id']}.words.json")
    recognized, recognized_word_positions = tokenize(words)
    source_tokens = []
    sentence_rows = []
    for first, last in paper['passages']:
        rows = []
        for text in source[str(first)]:
            displays = WORD_SPAN.findall(text)
            tokens = [token for word in displays for token in sentence_tokens(word)]
            start = len(source_tokens)
            source_tokens.extend(tokens)
            row = {'text': text, 'length': len(tokens), 'sourceStart': start, 'sourceEnd': len(source_tokens) - 1, 'matches': [], 'wordMappings': []}
            rows.append(row)
            sentence_rows.append(row)
        paper.setdefault('_transcript_groups', []).append({'range': [first, last], 'rows': rows})
    mapping = {}
    ranges = [(0, len(source_tokens), 0, len(recognized))]
    if word_windows is not None:
        ranges = []
        for group, (start, end) in zip(paper['_transcript_groups'], word_windows, strict=True):
            rows = group['rows']
            audio_start = next(i for i, position in enumerate(recognized_word_positions) if words[position].start >= start)
            audio_end = next((i for i in range(audio_start, len(recognized))
                              if words[recognized_word_positions[i]].start >= end), len(recognized))
            ranges.append((rows[0]['sourceStart'], rows[-1]['sourceEnd'] + 1, audio_start, audio_end))
    for source_left, source_right, audio_left, audio_right in ranges:
        matcher = SequenceMatcher(None, source_tokens[source_left:source_right],
                                  recognized[audio_left:audio_right], autojunk=False)
        for source_start, audio_start, size in matcher.get_matching_blocks():
            for offset in range(size):
                mapping[source_left + source_start + offset] = recognized_word_positions[audio_left + audio_start + offset]
    for row in sentence_rows:
        row['matches'] = [mapping[i] for i in range(row['sourceStart'], row['sourceEnd'] + 1) if i in mapping]
        row['wordMappings'] = [mapping.get(i) for i in range(row['sourceStart'], row['sourceEnd'] + 1)]
    groups = []
    for group in paper.pop('_transcript_groups'):
        interpolate_times(group['rows'], words)
        apply_clip_anchors(group['rows'], paper, *group['range'])
        sentences = []
        for row in group['rows']:
            apply_word_times(row, words)
            sentences.append({'text': row['text'], 'start': round(row['start'], 3), 'end': round(row['end'], 3), 'words': row['words']})
        groups.append({'range': group['range'], 'sentences': sentences})
    return groups


def main():
    result = {}
    for path in sorted((ROOT / 'public/data').glob('202*.json'), reverse=True):
        paper = json.loads(path.read_text())
        groups = build_paper(paper)
        result[paper['id']] = groups
        sentence_count = sum(len(group['sentences']) for group in groups)
        durations = [s['end'] - s['start'] for group in groups for s in group['sentences']]
        print(paper['id'], len(groups), '篇', sentence_count, '句；异常时长', sum(d <= 0 for d in durations), flush=True)
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
