import {mkdir, readFile, readdir, writeFile, copyFile} from 'node:fs/promises';
import {join, relative, resolve, extname} from 'node:path';

const root = resolve('web');
const types = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.txt': 'text/plain',
};

const assets = {};
for (const entry of (await readdir(root, {recursive: true, withFileTypes: true})).sort((a, b) =>
  join(a.parentPath, a.name).localeCompare(join(b.parentPath, b.name)))) {
  if (!entry.isFile() || entry.name === '.DS_Store') continue;
  const path = join(entry.parentPath, entry.name);
  const type = types[extname(path)];
  if (!type) throw new Error(`Unsupported site asset: ${path}`);
  assets[`/${relative(root, path)}`] = [`${type}; charset=utf-8`, await readFile(path, 'utf8')];
}

const translator = (await readFile(join(root, 'sentence-translation.js'), 'utf8')).replace(/^export /gm, '');
const worker = await readFile('worker.js', 'utf8');
await mkdir('dist/server', {recursive: true});
await mkdir('dist/.openai', {recursive: true});
await writeFile('dist/server/index.js', `const ASSETS = ${JSON.stringify(assets)};\n${translator}\n${worker}`);
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');
