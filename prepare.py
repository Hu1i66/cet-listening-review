import json
from pathlib import Path
import re
import unicodedata

from pypdf import PdfReader, PdfWriter

ROOT = Path(__file__).resolve().parent
SOURCES = ROOT.parent / "outputs/近两年六级听力真题"
OUT = ROOT / "public/data"
PASSAGES = [(1, 4), (5, 8), (9, 11), (12, 15), (16, 18), (19, 21), (22, 25)]
SOURCE_SITE = "https://english-exam.lazynote.cn/cet6/sections/listening"


def sets(document):
    bookmarks = document.outline
    pages = [document.get_destination_page_number(item) for item in bookmarks]
    for item, first, after in zip(bookmarks, pages, pages[1:] + [len(document.pages)]):
        year, month, variant = re.search(r"(\d+)年(\d+)月 第(\d+)套", item.title).groups()
        yield f"{year}-{int(month):02d}-{variant}", item.title, first, after


def normalize(text):
    text = unicodedata.normalize("NFKC", text).replace("\u00ad", "").replace("\u200b", "")
    return "\n".join(
        line.strip() for line in text.splitlines()
        if not re.search(r"懒笔记|真\s*题\s*卷|英语六级\s*202[456]|^第\s*\d+\s*页", line)
    )


def compact(text):
    return " ".join(text.split())


def explanation_field(text):
    text = re.split(
        r"(?m)^\s*(?:\d+\.\s*A\)|\d+\.\s*$|Section [ABC]\b|Directions:|Questions? \d+ to \d+\b)",
        text,
        maxsplit=1,
    )[0]
    return compact(text)


def options_from(text):
    text = re.split(r"(?m)^(?:Section [ABC]|Directions:|Questions? \d+ to \d+)", text)[0]
    opts = re.split(r"(?m)^(?:\d+\.\s+)?([ABCD])\)\s*", text)
    return {letter: compact(content) for letter, content in zip(opts[1::2], opts[2::2])}


def english_evidence(text):
    clips, lines = [], []
    for line in text.splitlines():
        if re.search(r"[\u4e00-\u9fff]", line):
            if lines:
                clips.append(compact(" ".join(lines)))
                lines = []
            continue
        if re.match(r"(?:\d+\.\s+[ABCD]\)|[ABCD]\)|Questions \d+ to|Section [ABC]|Directions:)", line):
            break
        if line:
            lines.append(line)
    if lines:
        clips.append(compact(" ".join(lines)))
    return [clip for clip in clips if re.search("[a-zA-Z]{2}", clip)]


def main():
    papers = PdfReader(SOURCES / "近两年六级听力真题_练习卷.pdf")
    answers = PdfReader(SOURCES / "近两年六级听力真题_答案解析.pdf")
    index = []
    for practice, key in zip(sets(papers), sets(answers), strict=True):
        slug, title, first, after = practice
        assert slug == key[0]
        page_text = normalize("\n".join(page.extract_text() for page in papers.pages[first:after]))
        option_blocks = re.split(r"(?m)^(?=\d+\.\s+A\))", page_text)[1:]
        extracted_options = [options_from(block) for block in option_blocks]
        assert len(extracted_options) == 25 and all(len(opts) == 4 for opts in extracted_options), slug
        key_text = normalize("\n".join(page.extract_text() for page in answers.pages[key[2]:key[3]]))
        question_blocks = re.split(r"【题目】\s*", key_text)[1:]
        assert len(question_blocks) == 25, slug
        questions = []
        for number, block in enumerate(question_blocks, 1):
            parts = re.split(r"【([^】]+)】", block)
            fields = dict(zip(parts[1::2], parts[2::2]))
            question = re.split(r"(?m)^\d+\.\s+A\)", parts[0])[0]
            answer_line = re.split(r"(?m)^\d+\.\s+A\)", fields["答案"])[0]
            answer_match = re.match(r"\s*([ABCD])\s*(?:\(([^)]+)\))?\s*(.*)", compact(answer_line))
            letter, kind, answer = answer_match.groups()
            options = extracted_options[number - 1]
            if answer and compact(answer).casefold().rstrip(".") != options[letter].casefold().rstrip("."):
                print(f"{slug} #{number}: answer text differs: {letter} {answer!r} / {options[letter]!r}")
            evidence = english_evidence(fields["定位"])
            if not evidence:
                print(f"{slug} #{number}: no English evidence")
            questions.append({
                "number": number, "stem": compact(question), "options": options,
                "answer": letter, "answerText": answer, "kind": kind or "",
                "evidence": evidence, "explanation": explanation_field(fields.get("信号", "")),
                "paraphrase": explanation_field(fields.get("替换", "")),
            })
        media, = (ROOT / "public/audio").glob(f"{slug}.*")
        paper = PdfWriter()
        paper.append(papers, pages=(first, after), import_outline=False)
        paper.write(OUT / f"{slug}.pdf")
        info = {
            "id": slug, "title": title, "audio": f"audio/{media.name}", "paper": f"data/{slug}.pdf",
            "source": f"{SOURCE_SITE}/{slug}/", "passages": PASSAGES,
        }
        index.append(info)
        (ROOT / "work" / f"{slug}.questions.json").write_text(
            json.dumps({**info, "questions": questions}, ensure_ascii=False, indent=2), encoding="utf-8",
        )
    (OUT / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
