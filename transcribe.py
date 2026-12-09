import argparse
import json
import os
from pathlib import Path
import subprocess

import mlx_whisper
import numpy as np

ROOT = Path(__file__).resolve().parent


def transcribe(path, ffmpeg):
    pcm = subprocess.check_output([
        ffmpeg, "-v", "error", "-i", str(path), "-ac", "1", "-ar", "16000",
        "-f", "s16le", "-",
    ])
    audio = np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768
    return mlx_whisper.transcribe(
        audio, path_or_hf_repo=os.environ.get("CET_WHISPER_MODEL", "mlx-community/whisper-small.en-mlx"),
        language="en", word_timestamps=True, condition_on_previous_text=False, verbose=None,
        hallucination_silence_threshold=3,
    )["segments"]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--ffmpeg", default="ffmpeg")
    parser.add_argument("sets", nargs="*")
    args = parser.parse_args()
    sources = sorted(
        (path for path in (ROOT / "public/audio").iterdir()
         if path.suffix.lower() in {".mp3", ".m4a", ".wav"} and path.stem != "demo"),
        reverse=True,
    )
    for path in sources:
        if args.sets and path.stem not in args.sets:
            continue
        output = ROOT / "work" / f"{path.stem}.words.json"
        if output.exists():
            continue
        print(f"Transcribing {path.name}", flush=True)
        segments = transcribe(path, args.ffmpeg)
        output.write_text(json.dumps(segments, ensure_ascii=False), encoding="utf-8")
        print(f"Saved {len(segments)} segments to {output.name}", flush=True)


if __name__ == "__main__":
    main()
