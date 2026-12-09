import argparse
from dataclasses import dataclass
import json
from pathlib import Path
import re

from rapidfuzz.distance import Levenshtein

ROOT = Path(__file__).resolve().parent
TOKEN = re.compile(r"[a-z0-9]+(?:'[a-z]+)?")


def normalize(text):
    return text.casefold().replace("’", "'")


@dataclass
class Word:
    text: str
    start: float
    end: float
    segment: int


def read_words(path):
    words = []
    for segment, item in enumerate(json.loads(path.read_text())):
        for word in item.get("words", []):
            words.append(Word(word["word"], word["start"], word["end"], segment))
    return words


def tokenize(words):
    tokens, positions = [], []
    for position, word in enumerate(words):
        for token in TOKEN.findall(normalize(word.text)):
            tokens.append(token)
            positions.append(position)
    return tokens, positions


def heading(words):
    for index, word in enumerate(words):
        if not normalize(word.text).strip().startswith("questions"):
            continue
        sample = "".join(w.text for w in words[index:index + 20])
        if re.match(r"\s*Questions?\s+\d+\s*(?:to|-|–)\s*\d+\s+(?:are\s+)?based", sample, re.I):
            yield index


def match(text, tokens, positions, lower=0, upper=float("inf")):
    query = TOKEN.findall(normalize(re.sub(r"\b[MW]:", "", text)))
    if not query:
        return None
    size = len(query)
    leads = {}
    for offset, token in enumerate(query):
        leads.setdefault(token, []).append(offset)
    candidates = set()
    for index, token in enumerate(tokens):
        if not lower <= positions[index] <= upper:
            continue
        for offset in leads.get(token, []):
            for delta in (-1, 0, 1):
                start = index - offset + delta
                if 0 <= start < len(positions) and lower <= positions[start] <= upper:
                    candidates.add(start)
    expansion = min(7, max(1, round(size * .22)))
    best = None
    for start in sorted(candidates):
        for length in range(max(1, size - expansion), size + expansion + 1):
            end = start + length
            if end > len(tokens) or positions[end - 1] > upper:
                continue
            score = Levenshtein.normalized_similarity(query, tokens[start:end])
            if best is None or score > best[0]:
                best = (score, positions[start], positions[end - 1])
            if score == 1:
                return best
    return best


def boundary(word):
    text = word.text.strip().rstrip('"”’')
    return bool(re.search(r"[.?!]$", text) and not re.fullmatch(r"(?:Dr|Mr|Mrs|Ms|St|U\.S|U\.K|[A-Z])\.", text))


def sentence_start(words, index):
    while index > 0:
        if boundary(words[index - 1]) or words[index].start - words[index - 1].end > 3:
            break
        index -= 1
    return index


def previous_sentence(words, index):
    if index == 0 or words[index].start - words[index - 1].end > 3:
        return index
    previous = sentence_start(words, index - 1)
    text = "".join(item.text for item in words[previous:index]).strip()
    if re.fullmatch(r"(?:Conversation|Passage|Recording)\s+(?:one|two|three|\d)[.!]?", text, re.I):
        return index
    return previous


def sentence_end(words, index):
    while index + 1 < len(words) and not boundary(words[index]):
        if words[index + 1].start - words[index].end > 3:
            break
        if re.match(r"\s*Questions?\s+\d+", "".join(w.text for w in words[index + 1:index + 4]), re.I):
            break
        index += 1
    return index


def passage_windows(questions, words, tokens, positions):
    before = 0
    windows = []
    for first, last in ((1, 4), (5, 8), (9, 11), (12, 15), (16, 18), (19, 21), (22, 25)):
        first_question = match(questions[first - 1]["stem"], tokens, positions, before)
        last_question = match(questions[last - 1]["stem"], tokens, positions, before)
        if (first_question and last_question and min(first_question[0], last_question[0]) >= .67
                and first_question[1] <= last_question[2]):
            upper = first_question[1]
            distance = [index for index in heading(words) if before < index < upper]
            if distance and words[upper].start - words[distance[-1]].start <= 18:
                upper = distance[-1]
            windows.append((before, upper))
            before = last_question[2] + 1
        else:
            windows.append((before, float("inf")))
    return windows


def align(paper, words):
    tokens, positions = tokenize(words)
    windows = passage_windows(paper["questions"], words, tokens, positions)
    report = []
    for question in paper["questions"]:
        number = question["number"]
        group = next(index for index, (first, last) in enumerate(paper["passages"]) if first <= number <= last)
        lower, upper = windows[group]
        evidence = []
        for excerpt in question["evidence"]:
            evidence.extend(part.strip() for part in re.split(r"\s+(?:\.{3}|…+)\s+", excerpt) if part.strip())
        best = []
        for quote in evidence:
            item = match(quote, tokens, positions, lower, upper)
            if not item or item[0] < .63:
                outside = match(quote, tokens, positions)
                if outside and (not item or outside[0] > item[0]):
                    item = outside
            if item:
                best.append((quote, *item))
        if not best:
            report.append({"question": number, "matches": []})
            continue
        ordered = sorted(best, key=lambda item: item[2])
        first_index = sentence_start(words, ordered[0][2])
        context = max(lower, previous_sentence(words, first_index))
        # Narrators introduce each conversation or recording separately from the passage.
        for i in range(max(0, context), ordered[0][2]):
            label = "".join(word.text for word in words[i:i + 2]).strip()
            if re.fullmatch(r"(?:Conversation|Passage|Recording)\s+(?:one|two|three|\d)[.!]?", label, re.I):
                context = i + 2

        last_index = sentence_end(words, max(item[3] for item in ordered))
        last_index = min(last_index, int(upper) - 1) if upper != float("inf") and upper > context else last_index
        question["review"] = [round(max(0, words[context].start - .07), 3), round(words[last_index].end + .12, 3)]
        question["clips"] = [
            {"text": quote, "start": round(max(0, words[start].start - .06), 3), "end": round(words[end].end + .1, 3)}
            for quote, score, start, end in ordered
        ]
        report.append({
            "question": number, "range": question["review"], "stem": question["stem"],
            "start": "".join(w.text for w in words[context:context + 14]).strip(),
            "end": "".join(w.text for w in words[max(context, last_index - 12):last_index + 1]).strip(),
            "matches": [
                {"score": round(score, 2), "quote": quote,
                 "heard": "".join(w.text for w in words[start:end + 1]).strip(),
                 "inPassage": lower <= start <= end <= upper}
                for quote, score, start, end in ordered
            ],
        })
    return report


def main():
    parser = argparse.ArgumentParser(description="将答案依据与原声转写对齐，生成单题回听区间。")
    parser.add_argument("sets", nargs="*", metavar="套卷编号", help="例如 2026-06-1，省略则处理全部套卷")
    args = parser.parse_args()
    for path in sorted((ROOT / "work").glob("*.words.json"), reverse=True):
        slug = path.name.split(".")[0]
        if args.sets and slug not in args.sets:
            continue
        paper = json.loads((ROOT / "work" / f"{slug}.questions.json").read_text())
        report = align(paper, read_words(path))
        for filename, data in [(f"{slug}.alignment.json", report), (f"{slug}.aligned.json", paper)]:
            (ROOT / "work" / filename).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        flagged = [(item["question"], [m["score"] for m in item["matches"]]) for item in report
                   if not item["matches"] or any(m["score"] < .82 or not m["inPassage"] for m in item["matches"])]
        print(slug, "待核对题目及匹配分", flagged, flush=True)


if __name__ == "__main__":
    main()
