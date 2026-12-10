#!/usr/bin/env python3
"""Build a compact ECDICT subset for English text used on the practice site."""

from __future__ import annotations

import argparse
import csv
import json
import re
from datetime import date
from pathlib import Path


ROOT = Path(__file__).resolve().parent
WORD = re.compile(r"[A-Za-z]+(?:['’][A-Za-z]+)?")
ENGLISH_RUN = re.compile(r"[A-Za-z][A-Za-z'’ -]{1,160}")


def strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for item in value.values():
            yield from strings(item)
    elif isinstance(value, list):
        for item in value:
            yield from strings(item)


def collect_vocabulary():
    words = set()
    phrases = set()
    paths = [
        *sorted((ROOT / "public" / "data").glob("*.json")),
        *sorted((ROOT / "public" / "reading" / "data").glob("[0-9]*.json")),
    ]
    for path in paths:
        for value in strings(json.loads(path.read_text(encoding="utf-8"))):
            for run in ENGLISH_RUN.findall(value):
                tokens = [token.casefold().replace("’", "'") for token in WORD.findall(run)]
                if not tokens:
                    continue
                words.update(tokens)
                for width in (2, 3, 4):
                    for index in range(len(tokens) - width + 1):
                        phrase = " ".join(tokens[index:index + width])
                        if len(phrase) <= 80:
                            phrases.add(phrase)
    return words, phrases


def clean_translation(value):
    text = (value or "").replace("\\n", "；").replace("\r", "").replace("\n", "；")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"；{2,}", "；", text)
    return text.strip(" ；")


def build(ecdict, output):
    words, phrases = collect_vocabulary()
    wanted = words | phrases
    entries = {}
    with ecdict.open(encoding="utf-8", newline="") as source:
        for row in csv.DictReader(source):
            word = (row.get("word") or "").strip().casefold().replace("’", "'")
            if word not in wanted or word in entries:
                continue
            translation = clean_translation(row.get("translation"))
            if not translation:
                continue
            entries[word] = {
                "phonetic": (row.get("phonetic") or "").strip(),
                "translation": translation[:480],
            }
    payload = {
        "meta": {
            "source": "ECDICT",
            "license": "MIT",
            "generated": date.today().isoformat(),
            "entries": len(entries),
        },
        "entries": entries,
    }
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    return len(entries), output.stat().st_size


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ecdict", type=Path)
    parser.add_argument(
        "--output",
        type=Path,
        default=ROOT / "public" / "dictionary" / "cet-site.json",
    )
    args = parser.parse_args()
    count, size = build(args.ecdict, args.output)
    print(f"wrote {count} entries, {size} bytes to {args.output}")


if __name__ == "__main__":
    main()
