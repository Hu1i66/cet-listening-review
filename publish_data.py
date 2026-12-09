import json
from pathlib import Path
import re

from align import match, read_words, tokenize

ROOT = Path(__file__).resolve().parent
corrections = json.loads((ROOT / 'work/corrections.json').read_text())
option_path = ROOT / 'work/option_explanations.json'
option_explanations = json.loads(option_path.read_text()) if option_path.exists() else {}
transcript_path = ROOT / 'work/transcripts.json'
transcripts = json.loads(transcript_path.read_text()) if transcript_path.exists() else {}
practice_windows = json.loads((ROOT / 'work/passage_practice.json').read_text())
review_dir = ROOT / 'work/review_notes'
spoken_questions = json.loads((review_dir / 'spoken_overrides.json').read_text())
for path in sorted((ROOT / 'work').glob('*.aligned.json')):
    paper = json.loads(path.read_text())
    paper['transcripts'] = transcripts.get(paper['id'], [])
    reviews = json.loads((review_dir / f"{paper['id']}.json").read_text())
    if set(reviews) != {str(q['number']) for q in paper['questions']}:
        raise ValueError(f"{paper['id']}: review notes must cover every question")
    paper['passagePractice'] = [
        {'range': question_range, 'start': start, 'end': end}
        for question_range, (start, end) in zip(paper['passages'], practice_windows[paper['id']], strict=True)
    ]
    words = read_words(ROOT / 'work' / f"{paper['id']}.words.json")
    tokens, positions = tokenize(words)
    for question in paper['questions']:
        number = question['number']
        key = str(number)
        question['optionAnalysis'] = option_explanations.get(paper['id'], {}).get(key, {})
        notes = reviews[key]
        passage = next(group for group in paper['transcripts'] if group['range'][0] <= number <= group['range'][1])
        steps = notes['steps']
        lines = [step['line'] for step in steps]
        if (
            any(set(notes[field]) != set(question['options']) or not all(
                text.strip() for text in notes[field].values()
            ) for field in ('choices', 'reasons'))
            or not notes['listen'].strip()
            or lines != sorted(set(lines))
            or not any(step['stage'] in ('decide', 'hold') for step in steps)
            or any(not 0 <= step['line'] < len(passage['sentences'])
                   or step['stage'] not in ('mark', 'decide', 'hold')
                   or not step['text'].strip() for step in steps)
        ):
            raise ValueError(f"{paper['id']} Q{number}: invalid review notes")
        question['reviewNotes'] = notes
        correction = corrections.get(paper['id'], {}).get(key)
        spoken = spoken_questions.get(paper['id'], {}).get(key)
        if spoken:
            question['spokenQuestion'] = spoken
        if correction:
            question.update(correction)
            if 'clips' in correction:
                continue
        split_clips = []
        for clip in question.get('clips', []):
            sentences = re.split(
                r'(?<!\bDr\.)(?<!\bMr\.)(?<!\bMrs\.)(?<!\bMs\.)(?<!\bProf\.)(?<=[.!?])\s+(?=[A-Z"“])',
                re.sub(r'\b[MW]:\s*', '', clip['text']),
            )
            if len(sentences) < 2:
                split_clips.append(clip)
                continue
            lower = next((i for i, word in enumerate(words) if word.end >= clip['start'] - .3), 0)
            upper = next((i for i, word in enumerate(words) if word.start > clip['end'] + .3), len(words)) - 1
            pieces = []
            for sentence in sentences:
                found = match(sentence, tokens, positions, lower, upper)
                if not found or found[0] < .88:
                    pieces = []
                    break
                _, start, end = found
                pieces.append({'text': sentence, 'start': round(max(0, words[start].start - .06), 3), 'end': round(words[end].end + .1, 3)})
                lower = end + 1
            split_clips.extend(pieces or [clip])
        question['clips'] = split_clips
    destination = ROOT / 'public/data' / f"{paper['id']}.json"
    destination.write_text(json.dumps(paper, ensure_ascii=False, indent=2), encoding='utf-8')
