"""暂存四六级公网版所需的网页和自写复盘数据。"""

import argparse
from pathlib import Path
import shutil
import json

from build_online_cet4 import export_catalog

ROOT = Path(__file__).resolve().parent


def inject_bootstrap(path, element_id, value):
    marker = f'<script id="{element_id}" type="application/json"></script>'
    payload = json.dumps(value, ensure_ascii=False, separators=(',', ':')).replace('</', r'<\/')
    html = path.read_text(encoding='utf-8')
    if marker not in html:
        raise ValueError(f'{path} 缺少 {element_id} 注入点')
    path.write_text(
        html.replace(marker, f'<script id="{element_id}" type="application/json">{payload}</script>'),
        encoding='utf-8',
    )


def stage(destination):
    web = destination / 'web'
    data = web / 'data'
    data.mkdir(parents=True, exist_ok=True)
    for name in (
        'index.html',
        'style.css',
        'app.js',
        'grading.js',
        'missed-navigation.js',
        'selection-translate.css',
        'selection-translate.js',
        'sentence-translation.js',
        'context-sense.js',
    ):
        shutil.copyfile(ROOT / 'public' / name, web / name)
    shutil.copyfile(ROOT / 'online-text.js', web / 'online-text.js')
    shutil.copytree(ROOT / 'public' / 'vendor', web / 'vendor',
                    dirs_exist_ok=True, ignore=shutil.ignore_patterns('.DS_Store'))
    shutil.copytree(ROOT / 'public' / 'dictionary', web / 'dictionary',
                    dirs_exist_ok=True, ignore=shutil.ignore_patterns('.DS_Store'))
    shutil.copytree(ROOT / 'public' / 'reading', web / 'reading',
                    dirs_exist_ok=True, ignore=shutil.ignore_patterns('.DS_Store'))
    shutil.copyfile(ROOT / 'deploy' / 'cet4-worker.js', destination / 'worker.js')
    shutil.copyfile(ROOT / 'deploy' / 'build.mjs', destination / 'build.mjs')
    (destination / '.gitignore').write_text('/dist/\n.DS_Store\n', encoding='utf-8')
    export_catalog(data)
    inject_bootstrap(web / 'index.html', 'catalog-bootstrap', {
        'cet4': json.loads((data / 'index-cet4.json').read_text(encoding='utf-8')),
        'cet6': json.loads((data / 'index.json').read_text(encoding='utf-8')),
    })
    inject_bootstrap(
        web / 'reading' / 'index.html',
        'reading-catalog-bootstrap',
        json.loads((web / 'reading' / 'data' / 'index.json').read_text(encoding='utf-8')),
    )


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('destination', type=Path)
    stage(parser.parse_args().destination)
