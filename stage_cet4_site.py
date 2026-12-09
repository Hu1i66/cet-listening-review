"""暂存四六级公网版所需的网页和自写复盘数据。"""

import argparse
from pathlib import Path
import shutil

from build_online_cet4 import export_catalog

ROOT = Path(__file__).resolve().parent


def stage(destination):
    web = destination / 'web'
    data = web / 'data'
    data.mkdir(parents=True, exist_ok=True)
    for name in ('index.html', 'style.css', 'app.js', 'grading.js'):
        shutil.copyfile(ROOT / 'public' / name, web / name)
    shutil.copyfile(ROOT / 'online-text.js', web / 'online-text.js')
    shutil.copytree(ROOT / 'public' / 'vendor', web / 'vendor',
                    dirs_exist_ok=True, ignore=shutil.ignore_patterns('.DS_Store'))
    shutil.copyfile(ROOT / 'deploy' / 'cet4-worker.js', destination / 'worker.js')
    shutil.copyfile(ROOT / 'deploy' / 'build.mjs', destination / 'build.mjs')
    (destination / '.gitignore').write_text('/dist/\n.DS_Store\n', encoding='utf-8')
    export_catalog(data)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('destination', type=Path)
    stage(parser.parse_args().destination)
